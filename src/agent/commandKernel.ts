import {
  createDefaultCampaignState,
  lookupSrdRules,
  mergeCampaignState,
  resolveDndSkill,
  type DndTableSnapshot,
  type InternalAgentAction,
} from '../a2a/dndSchema';

export type CommandSource = 'a2a' | 'mcp' | 'internal';

export interface CommandContext {
  source: CommandSource;
  actorId?: string;
  scope?: 'dm' | 'party' | 'agent' | 'public';
  requestId?: string;
  expectedStateVersion?: string;
  now?: () => string;
}

export interface CommandResult {
  ok: true;
  commandId: string;
  action: InternalAgentAction['type'];
  summaryText: string;
  structuredData: Record<string, unknown>;
  stateChanged: boolean;
  requiresInput: boolean;
  input?: {
    kind: 'roll' | 'approval';
    prompt: string;
    action: InternalAgentAction['type'];
  };
}

export interface CommandFailure {
  ok: false;
  code: 'INVALID_COMMAND' | 'VERSION_CONFLICT' | 'FORBIDDEN' | 'NOT_FOUND';
  message: string;
  details?: Record<string, unknown>;
}

export type CommandExecution = CommandResult | CommandFailure;

export interface CommandKernel {
  execute(
    action: InternalAgentAction,
    snapshot: DndTableSnapshot | null,
    context: CommandContext
  ): CommandExecution;
}

function commandId(context: CommandContext): string {
  return context.requestId || crypto.randomUUID();
}

function fail(code: CommandFailure['code'], message: string, details?: Record<string, unknown>): CommandFailure {
  return { ok: false, code, message, ...(details ? { details } : {}) };
}

function stateVersion(snapshot: DndTableSnapshot | null): string | null {
  return snapshot?.updatedAt || null;
}

function isMutation(action: InternalAgentAction): boolean {
  return action.type === 'prepare_check' || action.type === 'trigger_roll' || action.type === 'update_scene' || action.type === 'spawn_pin';
}

function allowsMutation(context: CommandContext): boolean {
  return context.scope === 'dm' || context.scope === 'agent' || context.source === 'a2a' || context.source === 'internal';
}

/**
 * Shared deterministic command layer. It contains no HTTP, provider or UI code,
 * so A2A and MCP can call exactly the same validation and state semantics.
 */
export function createCommandKernel(): CommandKernel {
  return {
    execute(action, snapshot, context) {
      if (isMutation(action) && !allowsMutation(context)) {
        return fail('FORBIDDEN', 'This command requires DM or trusted agent scope.');
      }

      if (context.expectedStateVersion && context.expectedStateVersion !== stateVersion(snapshot)) {
        return fail('VERSION_CONFLICT', 'The tabletop changed before this command was applied.', {
          expectedStateVersion: context.expectedStateVersion,
          actualStateVersion: stateVersion(snapshot),
        });
      }

      const id = commandId(context);
      const now = context.now || (() => new Date().toISOString());

      switch (action.type) {
        case 'get_context':
          return {
            ok: true,
            commandId: id,
            action: action.type,
            summaryText: snapshot
              ? `Tabletop ready: ${snapshot.checkLabel} (${snapshot.dcEnabled ? `DC ${snapshot.dcValue}` : 'Free Roll'}), active die ${snapshot.activeDice}.`
              : 'Arcane Dice tabletop is online at Cloudflare Edge.',
            structuredData: {
              provider: 'arcane-command-kernel',
              source: context.source,
              tableSnapshot: snapshot,
            },
            stateChanged: false,
            requiresInput: false,
          };

        case 'prepare_check':
          return {
            ok: true,
            commandId: id,
            action: action.type,
            summaryText: 'Prepared check configuration ready for the tabletop.',
            structuredData: {
              action: action.type,
              appliedConfig: action.payload,
              skillMetadata: action.payload.checkLabel ? resolveDndSkill(action.payload.checkLabel) : null,
              tableSnapshot: snapshot,
              stateVersion: stateVersion(snapshot),
            },
            stateChanged: true,
            requiresInput: false,
          };

        case 'trigger_roll':
          return {
            ok: true,
            commandId: id,
            action: action.type,
            summaryText: 'A real dice roll is requested from the Arcane Dice 3D tabletop.',
            structuredData: {
              action: action.type,
              rollParams: action.payload || {},
              tableSnapshot: snapshot,
              requestedAt: now(),
            },
            stateChanged: false,
            requiresInput: true,
            input: {
              kind: 'roll',
              prompt: 'Roll the requested dice on the 3D tabletop and return the attested result.',
              action: action.type,
            },
          };

        case 'update_scene': {
          const base = snapshot?.campaignState || createDefaultCampaignState();
          const updated = mergeCampaignState(base, action.payload);
          return {
            ok: true,
            commandId: id,
            action: action.type,
            summaryText: `Shared scene state updated: ${updated.location} (${updated.sceneTone}).`,
            structuredData: {
              action: action.type,
              campaignState: updated,
              stateVersion: updated.updatedAt,
            },
            stateChanged: true,
            requiresInput: false,
          };
        }

        case 'lookup_srd_rule': {
          const matches = lookupSrdRules(action.payload.query);
          return {
            ok: true,
            commandId: id,
            action: action.type,
            summaryText: matches.map((entry) => `${entry.title}: ${entry.summaryEn}`).join('\n'),
            structuredData: {
              query: action.payload.query,
              matchedSkill: resolveDndSkill(action.payload.query),
              matches,
            },
            stateChanged: false,
            requiresInput: false,
          };
        }

        case 'spawn_pin':
          return {
            ok: true,
            commandId: id,
            action: action.type,
            summaryText: 'A map pin command is ready for the Canvas layer.',
            structuredData: {
              action: action.type,
              pin: action.payload,
              stateVersion: stateVersion(snapshot),
            },
            stateChanged: true,
            requiresInput: false,
          };

        default:
          return fail('INVALID_COMMAND', 'Unsupported Arcane command.');
      }
    },
  };
}

export const arcaneCommandKernel = createCommandKernel();

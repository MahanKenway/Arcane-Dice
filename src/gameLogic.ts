export type DiceType = 'd2' | 'd3' | 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20' | 'd100' | string;

export interface RollAttestation {
  rollId: string;
  timestamp: string;
  source: '3d-physics' | 'math-fallback';
  notation: string;
  rolls: number[];
  modifier: number;
  guidanceValue?: number;
  total: number;
  algorithm: 'SHA-256' | 'FNV-1a-fallback';
  digest: string;
}

export interface RollResult {
  id: string;
  timestamp: number;
  notation: string;
  total: number;
  rolls: number[];
  modifier: number;
  diceType: DiceType;
  isCriticalSuccess?: boolean;
  isCriticalFailure?: boolean;
  advantageMode?: 'advantage' | 'disadvantage' | 'none';
  allDiceRolls?: { type: DiceType; value: number }[];
  guidanceValue?: number;
  dcTarget?: number | null;
  dcPassed?: boolean;
  checkLabel?: string;
  attestation?: RollAttestation;
}

export const rollDice = (diceType: DiceType, count: number = 1, modifier: number = 0): RollResult => {
  const numericPart = diceType.replace(/\D/g, '');
  const sides = numericPart ? parseInt(numericPart, 10) : 20;
  const rolls: number[] = [];
  let total = modifier;

  for (let i = 0; i < count; i++) {
    const roll = Math.floor(Math.random() * sides) + 1;
    rolls.push(roll);
    total += roll;
  }

  const isCriticalSuccess = diceType === 'd20' && rolls.length === 1 && rolls[0] === 20;
  const isCriticalFailure = diceType === 'd20' && rolls.length === 1 && rolls[0] === 1;

  const notation = `${count}${diceType}${modifier !== 0 ? (modifier > 0 ? '+' : '') + modifier : ''}`;

  return {
    id: Math.random().toString(36).substring(2, 9),
    timestamp: Date.now(),
    notation,
    total,
    rolls,
    modifier,
    diceType,
    isCriticalSuccess,
    isCriticalFailure,
  };
};

export const parseNotation = (notation: string): { count: number; type: DiceType; modifier: number } | null => {
  const match = notation.trim().toLowerCase().match(/^(\d*)?(d\d+)([+-]\d+)?$/);
  if (!match) return null;

  const count = match[1] ? parseInt(match[1], 10) : 1;
  const type = match[2] as DiceType;
  const modifier = match[3] ? parseInt(match[3], 10) : 0;

  return { count, type, modifier };
};

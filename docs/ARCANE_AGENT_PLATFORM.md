# Arcane Agent Platform

Arcane Dice باید از یک endpoint گفت‌وگویی به یک پلتفرم agent برای میزهای D&D تبدیل شود. طراحی این سند دو مسیر را از هم جدا می‌کند:

- **MCP** برای ابزارهای قابل‌اعتماد، قابل‌اعتبارسنجی و متصل به state واقعی میز.
- **A2A** برای همکاری agentها، روایت، delegation، streaming و توقف‌های انسانی.

هر دو مسیر از یک command kernel مشترک استفاده می‌کنند تا قوانین، امنیت و state در دو implementation جدا تکرار نشود.

## معماری هدف

```text
                         ┌────────────────────┐
                         │  Ikol / DM Client  │
                         └─────────┬──────────┘
                                   │
                    ┌──────────────┴──────────────┐
                    │                             │
             Streamable MCP                 A2A JSON-RPC
              /mcp + SSE                    /a2a + SSE
                    │                             │
                    └──────────────┬──────────────┘
                                   │
                         Arcane Command Kernel
                                   │
          ┌────────────────────────┼────────────────────────┐
          │                        │                        │
   Durable Object state       3D dice/HITL             Canvas + voice
   campaign / party / scene   attested roll             events / sync
```

## MCP surface

MCP روی `/mcp` با Streamable HTTP ارائه می‌شود. initialize یک session امن می‌سازد و هر درخواست بعدی با `Mcp-Session-Id` انجام می‌شود. برای قطع اتصال، SSE event id و resume cursor نگه‌داری می‌شود.

### ابزارهای read-only

| ابزار | کاربرد |
|---|---|
| `arcane.get_table_context` | snapshot میز، scene، campaign و آخرین roll معتبر |
| `arcane.get_campaign_timeline` | timeline وقایع، نوبت‌ها و تغییرات state |
| `arcane.get_party_presence` | بازیکن‌های حاضر، نقش‌ها و وضعیت اتصال |
| `arcane.get_canvas_context` | tokenها، markerها، fog و viewport بدون ارسال asset خام |
| `arcane.lookup_rule` | جست‌وجوی deterministic در SRD و rule index |
| `arcane.inspect_pending_input` | check یا rollای که منتظر تعامل بازیکن است |

### ابزارهای mutation با idempotency

| ابزار | کاربرد |
|---|---|
| `arcane.prepare_check` | آماده‌سازی skill، DC، modifier، advantage و narration hint |
| `arcane.request_roll` | ایجاد درخواست roll واقعی روی میز سه‌بعدی، بدون جعل نتیجه |
| `arcane.resolve_roll` | ثبت نتیجه‌ای که همراه attestation از میز آمده است |
| `arcane.update_scene` | تغییر location، tone، NPCها و beat داستان |
| `arcane.apply_consequence` | ثبت پیامد موفقیت، شکست، critical یا partial success |
| `arcane.update_canvas` | جابه‌جایی token، marker، fog یا initiative marker |
| `arcane.create_encounter` | ساخت encounter با initiative slots و objectiveها |
| `arcane.advance_turn` | گذر از نوبت با کنترل optimistic version |
| `arcane.save_checkpoint` | checkpoint قابل برگشت برای branch داستان |
| `arcane.restore_checkpoint` | بازگردانی state با تأیید DM |

### ابزارهای بلندمدت و approval

این ابزارها مستقیماً عمل نمی‌کنند و یک approval task می‌سازند:

- `arcane.generate_encounter`: encounter چندمرحله‌ای با budget، terrain و win condition.
- `arcane.simulate_branch`: شبیه‌سازی چند پیامد بدون تغییر state اصلی.
- `arcane.recap_session`: خلاصه ساختاریافته برای بازیکن‌ها با secret filtering.
- `arcane.propose_world_change`: پیشنهاد تغییر lore یا NPC، قابل قبول/رد توسط DM.
- `arcane.export_campaign`: خروجی portable برای backup یا اجرای آفلاین.

هر mutation دارای `requestId`، `actorId`، `expectedVersion` و `idempotencyKey` است. اگر version عوض شده باشد، ابزار به‌جای overwrite کردن state، conflict برمی‌گرداند.

## ایده‌های نوآورانه

### ۱. Story branching بدون خراب کردن campaign اصلی

`simulate_branch` state را در یک branch موقت clone می‌کند. Ikol می‌تواند سه تصمیم تاکتیکی را اجرا و پیامد احتمالی هرکدام را بررسی کند. فقط تصمیمی که DM تأیید می‌کند به campaign اصلی merge می‌شود.

### ۲. Roll attestation و ضدتقلب

هر roll با `rollId`، seed commitment، timestamp، dice configuration و signature میز ثبت می‌شود. Ikol فقط roll دارای attestation را برای narration قطعی قبول می‌کند. متن مدل هرگز منبع نتیجه تاس نیست.

### ۳. Shared blackboard برای چند agent

یک context مشترک با namespaceهای جدا ایجاد می‌شود:

- `public`: اطلاعاتی که بازیکن‌ها می‌بینند.
- `dm`: اطلاعات مخفی DM.
- `agent`: notes موقت agentها.
- `rules`: facts و citationهای rule engine.

Agentها فقط namespace مجاز خود را می‌خوانند. این کار جلوی لو رفتن HP مخفی، trap و انگیزه NPC را می‌گیرد.

### ۴. Agent delegation

Arcane می‌تواند کار را به agent تخصصی واگذار کند:

- Rules Agent برای SRD و conditionها.
- Encounter Agent برای balance و initiative.
- Lore Agent برای continuity داستان.
- Table Agent برای Canvas و dice.
- Safety Agent برای جلوگیری از mutation خطرناک یا افشای secret.

A2A task اصلی artifactهای این agentها را جمع می‌کند و یک پاسخ واحد به Ikol می‌دهد.

### ۵. Co-DM با سطح اختیار

هر session یک policy دارد:

- `observer`: فقط خواندن و پیشنهاد.
- `assistant`: prepare check و scene update محدود.
- `co-dm`: ساخت encounter و update canvas.
- `operator`: اجرای mutationهای حساس پس از approval.

این policy در server enforce می‌شود و به prompt مدل وابسته نیست.

### ۶. Event sourcing سبک

تغییرات مهم به شکل event ذخیره می‌شوند، نه فقط snapshot نهایی. این امکان‌ها را می‌دهد:

- replay جلسه برای debug؛
- undo امن؛
- timeline قابل‌نمایش؛
- sync مجدد دستگاهی که موقتاً آفلاین بوده؛
- مقایسه دو branch داستان.

### ۷. Recovery و offline continuation

اگر browser یا SSE قطع شود، task در Durable Object باقی می‌ماند. client با `tasks/get` یا subscription دوباره وصل می‌شود. roll pending تا زمان دریافت input واقعی بسته نمی‌شود.

### ۸. Voice turn protocol

Voice chat از متن معمولی جدا می‌شود. transcript با `turnId` و speaker role به A2A فرستاده می‌شود. MCP فقط commandهای تأییدشده را اجرا می‌کند. صدای بازیکن به‌تنهایی اجازه mutation حساس ندارد.

### ۹. Narrative consequence graph

به‌جای ذخیره یک متن طولانی، پیامدها به graph تبدیل می‌شوند:

```json
{
  "event": "bridge_collapsed",
  "causes": ["group_check_failed"],
  "effects": ["party_separated", "npc_alerted"],
  "visibility": "dm-and-party"
}
```

این graph به Ikol کمک می‌کند روایت فارسی را طبیعی نگه دارد و continuity بین sessionها از دست نرود.

### ۱۰. Observability قابل‌فهم برای DM

هر اجرای agent یک trace خلاصه دارد:

- task و parent task؛
- tool callها؛
- state version قبل و بعد؛
- provider استفاده‌شده؛
- علت `input-required`؛
- latency و retry؛
- artifactهای تولیدشده.

این trace نباید prompt محرمانه یا کلید provider را نشان دهد.

## قرارداد A2A پیشرفته

Agent Card باید این موارد را اعلام کند:

- streaming؛
- push notification برای taskهای طولانی؛
- input-required برای roll و approval؛
- skillهای جدا برای rules، combat، campaign و canvas؛
- extensionهای Arcane برای roll attestation، shared state و consequence graph.

جریان نمونه مبارزه:

```text
message/stream
  -> working: encounter analysis
  -> artifact: initiative proposal
  -> input-required: player approval or roll
  -> artifact: attested roll
  -> working: consequence resolution
  -> completed: narrative + scene update
```

A2A task باید `parentTaskId`، `correlationId`، `expectedStateVersion` و `artifact provenance` داشته باشد. پاسخ legacy فعلی همچنان برای compatibility پشتیبانی می‌شود.

## امنیت

- MCP session ID فقط یک شناسه تصادفی است و نقش authentication ندارد.
- endpointهای عمومی از OAuth 2.1 یا token محدودشده استفاده می‌کنند.
- Service Binding داخلی Ikol به‌عنوان مسیر trusted حفظ می‌شود.
- mutationها schema validation، rate limit، replay protection و idempotency دارند.
- CORS محدود به originهای شناخته‌شده خواهد شد؛ wildcard فقط برای endpointهای read-only عمومی باقی می‌ماند.
- secretها در browser bundle، Agent Card یا artifact قرار نمی‌گیرند.
- داده‌های DM و بازیکن با visibility policy فیلتر می‌شوند.

## ترتیب پیاده‌سازی

1. استخراج `Arcane Command Kernel` از actionهای فعلی و reuse در A2A.
2. افزودن `/mcp` با `initialize`، `notifications/initialized`، `tools/list` و `tools/call`.
3. اتصال ابزارهای read-only به snapshot و Durable Object.
4. افزودن mutationهای idempotent با approval و version conflict.
5. اتصال `request_roll` به HITL واقعی و roll attestation.
6. افزودن task registry مشترک برای MCP و A2A و resume بعد از قطع اتصال.
7. اضافه‌کردن branch simulation، event timeline و delegated agents.
8. فعال‌سازی OAuth و origin محدود پس از تأیید دامنه `arcane-dice.ir`.

## معیار پذیرش نسخه اول

- Ikol بتواند از `/mcp` ابزارهای context، rule lookup، prepare check و request roll را کشف و اجرا کند.
- `request_roll` نتیجه را تولید نکند و در وضعیت `input-required` بماند.
- نتیجه فقط با attestation میز سه‌بعدی به task وارد شود.
- تغییر scene از MCP و A2A یک state مشترک بسازد.
- قطع SSE باعث از بین رفتن task یا roll pending نشود.
- یک client قدیمی A2A همچنان پاسخ legacy فعلی را دریافت کند.
- mutation تکراری با همان idempotency key فقط یک بار اعمال شود.
- اطلاعات DM در پاسخ player scope ظاهر نشود.

منابع استاندارد: [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-03-26/basic/transports) و [A2A streaming and async tasks](https://a2a-protocol.org/latest/topics/streaming-and-async/).

# Фронтенд ← бекенд: мапінг полів

Для того, хто робить дашборд. Пише кібер A, бо це семантика полів детектора.

## Проблема

`frontend/src/services/api.ts` робить так:

```ts
return (await res.json()) as SiteTelemetry[];
```

`as` у TypeScript нічого не перевіряє в рантаймі — це обіцянка компілятору, а не конвертація.
На моках усе працює, бо моки писані під `SiteTelemetry`. Живий бекенд віддає інші поля
(див. [`docs/contracts/verdict.json`](../docs/contracts/verdict.json)), тому:

```ts
// SiteCard.tsx:191
{site.attack_probability.toFixed(2)}   // undefined.toFixed is not a function
// SiteCard.tsx:215
{site.n95_minutes.toFixed(1)}          // те саме
```

Картка об'єкта **падає з TypeError на першому ж живому вимірі**. Потрібен шар перетворення
між `fetch` і типами UI.

## Таблиця

| Бекенд (`GET /sites`) | Тип | UI (`SiteTelemetry`) | Що робити |
|---|---|---|---|
| `site_id` | string | `id` | перейменувати |
| `site_name` | string | `name` | перейменувати; може бути `""` |
| `sector` | `energy` / `telecom` / `port` | `type` | `energy → grid`, `telecom → telecom`, `port → port` |
| `lat`, `lon` | number \| **null** | `lat`, `lon` | null = об'єкт не показуємо на карті (не 0, 0 — це Атлантика) |
| `updated_at` | ISO 8601 | `updated_at` | без змін |
| `p_attack` | number 0..1 | `attack_probability` | перейменувати |
| `verdict` | `trust` / `suspect` / `distrust` | `verdict` | `suspect → suspicious`, `distrust → do_not_trust` |
| — | | `status` | `trust → trusted`, `suspect → suspicious`, `distrust → untrusted` |
| `holdover_min` | number \| **null** | `n95_minutes` | **найчастіше null** — див. нижче |
| `reasons` | **string[]** | `reasons` | масив рядків, не об'єктів — див. нижче |
| `checks_used` | string[] | **немає в UI** | треба додати — див. нижче |
| `z` | number \| null | — | сюрприз годинника в сигмах; null коли виміру часу немає |
| `gap_jump_s` | number \| **null** | **немає в UI** | зсув часу через останню втрату сигналу, с. Треба показати — див. нижче |
| `time_error_s` | number \| null | — | для картки: `Δt = {x * 1e6} мкс` |
| `osnma_ok` | 0 / 1 / **null** | `osnma_authenticated: boolean` | **булеве поле не годиться** — див. нижче |

## П'ять місць, де потрібен не перейменування, а рішення

### 1. `holdover_min` майже завжди `null`

N95 приходить **тільки** коли `verdict === "distrust"` і фільтр має щонайменше 60 секунд
довіреного часу. У всіх інших випадках це `null` — і це правильно: показати число, якого ми
не знаємо, гірше, ніж не показати нічого.

```ts
n95_minutes: v.holdover_min            // number | null, не number
```

В UI: `null` → «—» або «ще рахуємо», не `0.0 min` і не `NaN`.

### 2. `reasons` — масив рядків

Бекенд шле `["position_jump", "cusum_alarm"]`, UI чекає `[{code, label, passed}]`.
Можливі значення й підписи:

| code | що показати |
|---|---|
| `time_jump` | Різкий стрибок часу в одній секунді |
| `osnma_fail` | Підпис Galileo OSNMA не пройшов |
| `cn0_uniform` | Однакова сила сигналу від усіх супутників |
| `position_jump` | Стрибок позиції нерухомого об'єкта |
| `cusum_alarm` | Накопичений зсув часу |
| `gap_jump` | Час «поїхав», поки приймач не бачив сигнал |
| `no_data` | Немає жодних вимірів цієї секунди |

`reasons` — це те, що **спрацювало**, тобто завжди «погано». Поля `passed: true` для них не буває.

### 3. `checks_used` — чого в UI зараз немає зовсім

Це список перевірок, які **мали дані** цієї секунди. Правило з контракту дослівно:

> UI: a check NOT in this list is 'no data', never 'passed'.

Тобто на кожну з чотирьох перевірок стан не двійковий, а **тристановий**:

```ts
check in reasons        -> спрацювала (червоне)
check in checks_used    -> перевірена, чисто (зелене)
інакше                  -> немає даних (сіре)
```

Це не дрібниця. На живому телефоні працюють лише 2 перевірки з 6 (немає PPS, немає OSNMA),
а на записі FGI — 4 з 6. Якщо показати відсутню перевірку як пройдену, карта скаже оператору,
що Galileo перевірено, хоча його ніхто не перевіряв.

Перевірок шість: `time_jump`, `osnma_fail`, `cn0_uniform`, `position_jump`, `cusum_alarm`,
`gap_jump`. Остання — особлива: вона говорить не про цю секунду, а про те, яким годинник
повернувся з останньої втрати сигналу, і тримає свою відповідь 60 с. Тому секунда, у якій
`checks_used` містить **лише** `gap_jump`, сама не виміряла нічого — у `reasons` там буде
ще й `no_data`.

### 4. `gap_jump_s` — єдине число, яке можна порівняти з нормативом

`p_attack` некалібрований (див. [LIMITS.md](LIMITS.md), розділ 1), а `gap_jump_s` — це
виміряні секунди: на скільки час зсунувся через останню втрату сигналу порівняно з тим, що
прогнозувала модель годинника. Допуск енергетики — 1 мкс, телекому — 1,5 мкс.

```ts
// у картці об'єкта, лише коли gap_jump_s !== null
const tol = site.type === 'telecom' ? 1.5e-6 : 1e-6;
const out = Math.abs(v.gap_jump_s) > tol;      // час поза бюджетом сектора
`Δt крізь розрив: ${(v.gap_jump_s * 1e6).toFixed(2)} мкс${out ? ' — поза допуском' : ''}`
```

`null` — порівняння ще не було (або минуло більше 60 с), показувати нічого не треба.

### 5. `osnma_authenticated?: boolean` не вміє сказати «не знаю»

`osnma_ok` має три стани: `1` пройшов, `0` провалився, `null` недоступний. У записі FGI він
`null` у **всіх** рядках, на телефоні — завжди. Булеве поле покаже або галочку, або хрест,
і обидва збрешуть. Треба `boolean | null` і сірий стан в інтерфейсі.

## Приклад перетворення

```ts
function toSiteTelemetry(v: VerdictFromBackend): SiteTelemetry {
  const SECTOR: Record<string, SiteType> = { energy: 'grid', telecom: 'telecom', port: 'port' };
  const STATUS: Record<string, SiteStatus> = {
    trust: 'trusted', suspect: 'suspicious', distrust: 'untrusted',
  };
  const VERDICT: Record<string, SiteVerdict> = {
    trust: 'trust', suspect: 'suspicious', distrust: 'do_not_trust',
  };
  const CHECKS = ['time_jump', 'osnma_fail', 'cn0_uniform',
                  'position_jump', 'cusum_alarm', 'gap_jump'] as const;

  return {
    id: v.site_id,
    name: v.site_name || v.site_id,
    type: SECTOR[v.sector] ?? 'sensor',
    lat: v.lat, lon: v.lon,
    status: STATUS[v.verdict],
    verdict: VERDICT[v.verdict],
    attack_probability: v.p_attack,
    n95_minutes: v.holdover_min,              // number | null
    gap_jump_s: v.gap_jump_s,                 // number | null, секунди
    osnma_authenticated:                      // boolean | null
      v.osnma_ok === null || v.osnma_ok === undefined ? null : v.osnma_ok === 1,
    reasons: CHECKS.map((code) => ({
      code,
      label: LABELS[code],
      state: v.reasons.includes(code) ? 'fired'
           : v.checks_used.includes(code) ? 'clean'
           : 'no_data',
    })),
    updated_at: v.updated_at,
  };
}
```

`attack_probability_ci`, `clock_cone`, `recommendation`, `operator`, `standard` бекенд зараз
**не віддає взагалі** — вони є лише в моках. Або прибрати з живого режиму, або домовитися з B,
що він їх додасть. Конус похибки годинника можна побудувати з `z` і `holdover_min`, але зараз
такого ендпоїнта немає.

## Як перевірити, не чекаючи сенсора

```bash
curl -X POST http://localhost:8000/measurements -H 'Content-Type: application/json' -d '{
  "site_id":"test-01","lat":50.45,"lon":30.52,
  "time_error":8.0374e-3,"cn0_std":3.3,"pos_jump":65.5,"osnma_ok":null}'
curl http://localhost:8000/sites
```

Друга команда покаже рівно ту форму, під яку треба писати мапінг.

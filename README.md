# SpoofWatch

**Чи можна зараз вірити супутниковому часу — і скільки хвилин є в запасі, якщо ні.**

SpoofWatch стежить за GNSS-приймачами підстанцій, веж 5G і портів, ловить підміну часу й позиції
і каже оператору й SOC, що робити: вердикт `trust / suspect / distrust`, причина, запас резервного
годинника N₉₅ і алерт у SIEM.

> **EN.** SpoofWatch is a shared GNSS spoofing monitor for grid, telecom and port operators. It
> checks time, position and signal strength (Galileo OSNMA support built in), tells the operator
> when to stop trusting GNSS and how long the backup clock will hold, and raises a Wazuh alert.

🌐 **Демо:** [spoofwatch.butyrin.dev](https://spoofwatch.butyrin.dev) ·
12-й CASSINI Hackathon «EU Space for Peace and Resilience», Київ, 27–29.11.2026 ·
челендж №1 — Cybersecurity for space-based strategic enablers

---

## Проблема

Енергомережа й 5G живуть за GNSS-часом: вимірювання в мережі (PMU, IEEE C37.118) — близько
**1 мкс**, базові станції 5G (ITU-T G.8271) — **±1,5 мкс**. Синхронний спуфер зсуває час
повільно, і звичайний приймач цього не помічає. Рада ЄС прямо називає GNSS-час критичним для
«power grids» (док. 9188/25), а випадків спуфінгу в авіації у 2025 році на 193% більше, ніж у
2023-му (IATA). Але карти глушіння показують **небо**, а не землю.

## Що робить SpoofWatch

```
GNSS-приймач ──► перевірки ──────────────► ймовірність атаки ──► вердикт ──► дія
                 • час проти моделі         (LLR, лише ті,         trust      • карта всіх операторів
                   годинника (Калман,         що спрацювали)       suspect    • алерт у Wazuh
                   CUSUM, gap_jump)                                distrust   • макет підстанції
                 • стрибок позиції                                            перемикається на
                 • однакова сила сигналу                                      резервний годинник
                 • Galileo OSNMA                                              + відлік N₉₅
```

1. **Перевірка довіри** на кожну секунду: модель годинника з фільтром Калмана, CUSUM на повільний
   зсув, `gap_jump` — зсув часу, що стався, поки приймач не бачив сигналу.
2. **N₉₅** — скільки хвилин резервний годинник лишається в допуску з імовірністю 95%.
3. **Спільна карта** об'єктів кількох операторів: одна атака видна всім сусідам.
4. **Інтеграція в SOC**: алерт у Wazuh (правила рівня 8 і 12) і плейбук аналітика.

## Результати на реальних записах атак

Не синтетика: сирі I/Q-записи, оброблені gnss-sdr, прогнані через той самий детектор, що й на сервері.

| Запис | Що сталося | Результат SpoofWatch |
|---|---|---|
| **FGI-SpoofRepo TG_SFMC** — синхронний спуфінг позиції, 347 с | позицію зсунуто на 67 м (медіана), до 108,5 м; звичайний приймач не попереджає | **252 з 252** секунд атаки — не `trust`; перевірка позиції спрацювала на **227 з 227** секунд з вимірами; **0** хибних тривог на 95 с чистої ділянки |
| **FGI OSNMA, чисте небо** — незалежний запис, 435 с | атаки немає | пороги з **іншого** запису → **435 `trust`, 0 тривог** |
| **TEXBAT ds3** — time push, Університет Техасу | час зсунуто на **+1,26 мкс** (понад допуск енергетики 1 мкс), поки приймач 65 с не бачив сигналу | перша реакція через **~6 с** після задокументованого початку зсуву; `gap_jump` називає зсув у мікросекундах; **0 хибних тривог на 1727** чесних перезахопленнях |
| TEXBAT ds3, коротший прогін (179 с) | зсув без втрати сигналу | `distrust` на 135-й секунді: `time_jump` + `cusum_alarm` + `position_jump` |
| **Wazuh SIEM** | наскрізна перевірка | алерт **рівня 12** проіндексовано в Wazuh ([скріншот](backend/docs/wazuh_alert_proof.png)) |

**Разом 614 с реальних чистих даних без жодної тривоги.** Поріг стрибка позиції має робоче вікно
12–60 м: на всіх реальних даних це 0 хибних з 530 і 227 виявлених з 227, запас між чистим і
атакою — у 5 разів.

Математика на моделі (для генератора підстанції, **не виміряно на залізі**): N₉₅ = 10 хв для TCXO і
225 хв для OCXO; оцінка N₉₅ помиляється в бік безпеки (4,0% перевищень при цільових 5%);
0,26 хибних тривог CUSUM на добу при виявленні зсуву від 0,3 нс/с за 2 хв.

Деталі й відтворення: [results/real_data_metrics.md](results/real_data_metrics.md),
[results/before_after.md](results/before_after.md).

## Чесно про межі

Кажемо це першими, а не чекаємо запитання ([math/LIMITS.md](math/LIMITS.md)):

- **`p_attack` — впорядкування, а не виміряна ймовірність.** Ваги перевірок поки припущені.
- **OSNMA реалізовано, але на реальному сигналі не прогнано:** у відкритому записі FGI за 460 с
  не зібрався ключ (DSM-KROOT 4 блоки з 8).
- **На записі зі зсувом позиції досягається лише `suspect`:** час там не підміняли, а для
  `distrust` потрібні дві незалежні перевірки.
- **Живий сенсор (телефон) має 2 перевірки з 4:** без виходу PPS немає мікросекундного часу.
- **Чутливість на реальному приймачі — від 100 нс/с** (годинник хост-машини), а 0,3 нс/с —
  це модель OCXO. Каталожна стабільність того годинника помилялася на три порядки, і ми це
  показали на даних.

## Архітектура

```
телефон / сенсор ──┐                                   ┌──► Wazuh SIEM (UDP syslog, правила 100501/100502)
записи FGI, TEXBAT ┴──► backend (FastAPI) ──► math/Detector.step() ──► вердикт ──┼──► фронтенд: карта й картка об'єкта
   (data/pipeline)                                                               └──► макет підстанції (ESP32): LED + відлік N₉₅
```

Формати між частинами заморожено в JSON-схемах [docs/contracts/](docs/contracts/)
(`measurement` → `verdict` → `siem_alert`) і перевірено на 570 реальних секундах: 0 помилок схеми.

## Швидкий старт

Усе з кореня репозиторію. Python 3.10+, Node 18+.

```bash
# 1. Математика: регресійні перевірки на синтетиці й реальних треках
pip install -r math/requirements.txt
cd math && python make_test_data.py && python selftest.py && cd ..

# 2. Бекенд (Swagger: http://127.0.0.1:8000/docs)
pip install -r backend/requirements.txt
uvicorn backend.app.main:app --host 0.0.0.0 --port 8000

# 3. Фронтенд (http://localhost:5173; без бекенду сам переходить у демо-режим)
cd frontend && npm install && npm run dev

# 4. Атака на живий бекенд: 90 с чистого неба, потім 60 с зсуву часу (синтетика)
python sensor/substation/test_feed.py --server http://127.0.0.1:8000 --site substation-kyiv-01
```

- Wazuh у Docker і правила SpoofWatch — [backend/README.md](backend/README.md).
- Живий сенсор (телефон) і макет підстанції на ESP32-S3 — [sensor/README.md](sensor/README.md).
- Обробка сирих записів gnss-sdr — [data/pipeline/gnss-sdr/README.md](data/pipeline/gnss-sdr/README.md).

## Документи

| | |
|---|---|
| [results/real_data_metrics.md](results/real_data_metrics.md) | метрики на реальних записах: хибні тривоги, поріг, TEXBAT |
| [results/before_after.md](results/before_after.md) | «до / після» на реальному записі атаки FGI |
| [math/README.md](math/README.md) | модель годинника, N₉₅, CUSUM, `gap_jump`, ROC |
| [math/LIMITS.md](math/LIMITS.md) | межі наших чисел — що можна казати, а що ні |
| [docs/business/business-plan.md](docs/business/business-plan.md) | клієнти, конкуренти, ціни, фінансовий прогноз, roadmap |
| [docs/soc/playbook.md](docs/soc/playbook.md) | плейбук SOC-аналітика: дії за вердиктом і причиною |
| [threat-model/README.md](threat-model/README.md) | модель загроз самого SpoofWatch |
| [docs/contracts/](docs/contracts/) | JSON-схеми обміну між частинами |
| [backend/README.md](backend/README.md) | API, Wazuh, наскрізна перевірка |
| [frontend/README.md](frontend/README.md) | консоль оператора, демо-сценарії |
| [sensor/README.md](sensor/README.md) | живий сенсор і макет підстанції |
| [docs/SpoofWatch_plan.md](docs/SpoofWatch_plan.md) | початковий план команди |
| [ARCHITECTURE.md](ARCHITECTURE.md) · [AGENTS.md](AGENTS.md) | хто де працює, правила репозиторію |

## Дані

- **FGI-SpoofRepo** і **FGI OSNMA** — Finnish Geospatial Research Institute, Fairdata/Etsin, CC BY 4.0.
- **TEXBAT** — Radionavigation Laboratory, University of Texas at Austin (Humphreys et al., ION GNSS
  2012). Автори просять сирі записи не поширювати, тому в репозиторії лише треки й числа.

## Команда

| Роль | Зона |
|---|---|
| Кібер A | математика: модель годинника, N₉₅, CUSUM, ймовірність атаки |
| Кібер B | бекенд і інтеграція з Wazuh SIEM |
| Кібер C | дані й обробка записів, контракти, метрики, модель загроз |
| Кібер D | бізнес-план, SOC-плейбук, питч |
| Комп'ютерні науки | фронтенд: карта й консоль оператора |
| Робототехніка | живий сенсор і макет підстанції |

⚠️ **Жодних реальних GNSS-передач.** Атака існує лише як запис, поданий у програму.

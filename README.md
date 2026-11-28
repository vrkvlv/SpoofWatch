# SpoofWatch

Спільна карта GNSS-атак для енергетики, зв'язку й портів: перевіряє Galileo OSNMA і час
та каже оператору, що робити.

> SpoofWatch: a shared GNSS spoofing map for grid, telecom and port operators,
> using Galileo OSNMA to tell them when to stop trusting GNSS.

12-й CASSINI Hackathon «EU Space for Peace and Resilience», челендж №1 —
Cybersecurity for space-based strategic enablers.

## Документи

| Файл | Про що |
|---|---|
| [docs/SpoofWatch_plan.md](docs/SpoofWatch_plan.md) | ідея, математика, ролі, план питчу |
| [ARCHITECTURE.md](ARCHITECTURE.md) | хто в якій папці працює, потік даних, інтерфейс A ↔ B |
| [AGENTS.md](AGENTS.md) | спільні правила роботи в репо |

## Швидкий старт (математика)

```bash
pip install -r math/requirements.txt
cd math
python make_test_data.py    # синтетичні CSV замість реальних даних
python detector.py          # прогін детектора на сценарії атаки
python analyze_clock.py     # девіація Аллана, фіт q1/q2
python experiments.py       # N95, валідація, CUSUM, ROC
```

⚠️ Жодних реальних GNSS-передач. Атака існує лише як запис, поданий у програму.

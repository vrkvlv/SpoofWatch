# SpoofWatch — архітектура репозиторію

Хто в якій папці працює, що кому можна імпортувати і де лежить межа між частинами.
Базується на ролях з [SpoofWatch_plan.md](docs/SpoofWatch_plan.md), розділ 4.

---

## 1. Дерево папок і власники

```
SpoofWatch/
├── AGENTS.md                 спільні правила роботи в репо (усі)
├── ARCHITECTURE.md           цей файл
├── README.md                 вхідна точка
│
├── docs/                     власник: D (бізнес) + C (контракти)
│   ├── SpoofWatch_plan.md        план команди
│   ├── contracts/                ФОРМАТИ JSON — заморожує C у першу годину
│   │   ├── measurement.json      що сенсор/дані надсилають на сервер
│   │   ├── verdict.json          що математика повертає серверу
│   │   └── siem_alert.json       що сервер надсилає у Wazuh
│   ├── business/                 конкуренти, модель, цифри, roadmap (D)
│   └── soc/                      плейбук SOC-аналітика (D + B)
│
├── math/                     власник: A (кібер A, математика)
│   ├── spoofmath.py              чисті формули: Калман, N95, CUSUM, LLR, Аллан
│   ├── detector.py               онлайн-детектор, один екземпляр на приймач
│   ├── analyze_clock.py          Аллан + фіт q1/q2 з лога робототехніка
│   ├── experiments.py            N95, валідація, CUSUM, ROC, фьюжн
│   ├── make_test_data.py         синтетичні CSV, поки немає реальних даних
│   ├── requirements.txt
│   └── out/                      графіки й CSV (у git не йде)
│
├── backend/                  власник: B (бекенд і SIEM)
│   ├── app/                      FastAPI: прийом вимірів, зберігання подій
│   ├── siem/                     webhook у Wazuh
│   └── tests/
│
├── data/                     власник: C (дані, інтеграція, метрики)
│   ├── raw/                      сирі FGI / логи сенсора (у git не йде)
│   ├── processed/                чисті таблиці для A (у git не йде)
│   ├── pipeline/                 скрипти обробки FGI, перевірка OSNMA
│   └── scenarios/                опис сценаріїв прогонів
│
├── frontend/                 власник: комп'ютерні науки
│   ├── карта Leaflet + OpenStreetMap, картка об'єкта, стрічка подій
│   └── кнопка «запустити сценарій»
│
├── sensor/                   власник: робототехнік
│   ├── gnss/                     Raspberry Pi / ESP32 → виміри на сервер
│   ├── substation/               макет на Arduino: LED, RTC, відлік N95
│   └── logs/                     записи RTC+GNSS для A (у git не йде)
│
├── results/                  власник: C
│   ├── before_after.md           таблиця «до / після»
│   └── metrics/                  знімки ROC, часу виявлення, хибних тривог
│
└── threat-model/             власник: C
    └── захист самого SpoofWatch: підпис даних сенсорів, автентифікація
```

---

## 2. Потік даних

```
sensor/ ──────┐
              ├──► backend/app ──► math/detector.Detector.step() ──► verdict
data/pipeline ┘         │                                              │
                        ├──► backend/siem ──► Wazuh (siem_alert.json)  │
                        └──► frontend (карта, картка об'єкта) ◄─────────┘

data/pipeline ──► data/processed/*.csv ──► math/experiments.py ──► results/metrics
sensor/logs   ──► math/analyze_clock.py ──► q1, q2 ──► math/spoofmath.OSCILLATORS
```

---

## 3. Правила залежностей (головне)

| Напрям | Можна? |
|---|---|
| `backend` → `math` | **так** — сервер викликає `Detector.step()` |
| `math` → `backend`, `data`, `frontend` | **ні** — математика не знає про сервер і диск |
| `backend` → `data/processed` | так, лише читання |
| `frontend` → `backend` | так, лише через HTTP + `docs/contracts` |
| `math` → сторонні бібліотеки | лише numpy + matplotlib |

**Чому так:** B за планом «вбудовує функції A і сам нічого не рахує». Якщо математика почне
читати файли чи знати про FastAPI, її не можна буде ні протестувати окремо, ні показати журі
як незалежний модуль. Єдина точка стику — `Detector.step(...)` → dict.

---

## 4. Межі між людьми (щоб не було конфліктів у git)

- Кожен комітить **тільки у свою папку**. Чужу папку не чіпаємо — пишемо власнику.
- `docs/contracts/` змінює **тільки C**, і тільки до кінця першої години. Після цього формат
  заморожений: усі четверо вже пишуть код під нього.
- Спільні файли (`README.md`, `ARCHITECTURE.md`, `AGENTS.md`) — зміна тільки через PR.
- Згенеровані артефакти (`math/out/`, `data/raw/`, `data/processed/`, `sensor/logs/`, `*.png`)
  у git не йдуть. Числа для питчу зберігаємо руками в `results/`.

---

## 5. Гілки

```
main                       лише те, що працює; docs + архітектура
cyber-a/math               математика (A)
cyber-b/backend            сервер і SIEM (B)
cyber-c/data               пайплайн FGI, OSNMA, метрики (C)
cyber-d/docs               бізнес, слайди, плейбук (D)
cs/frontend                карта й панель
robotics/sensor            сенсор і макет
```

Мердж у `main` — через PR, коли частина реально запускається. На хакатоні не тримаємо гілку
довше ніж пів дня: краще дрібні коміти в main, ніж великий мердж у суботу ввечері.

---

## 6. Інтерфейс A ↔ B (конкретно)

```python
# Увага: папку math/ НЕ можна імпортувати як пакет — `math` це вбудований модуль Python.
# Тому бекенд додає math/ у sys.path і імпортує модуль напряму (так зроблено в backend/app/main.py):
import sys
from pathlib import Path
sys.path.append(str(Path(__file__).resolve().parents[2] / "math"))

from detector import Detector, siem_alert

det = Detector(osc="ocxo", sector="energy")   # один на приймач, живе в пам'яті сервера

result = det.step(
    time_error=...,   # с, різниця GNSS-часу й локального годинника
    cn0_std=...,      # дБГц, розкид сили сигналу по супутниках
    pos_jump=...,     # м, стрибок позиції нерухомого об'єкта
    osnma_ok=...,     # 1 = підпис Galileo пройшов, 0 = ні
)
# -> {"z", "p_attack", "verdict": trust|suspect|distrust, "reasons": [...], "holdover_min"}

if result["verdict"] != "trust":
    send_to_wazuh(siem_alert(site_id, result))
```

Сервер **не чіпає** поля всередині `Detector` і не перераховує `p_attack` сам.

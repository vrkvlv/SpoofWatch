# `sensor/` — живий сенсор і макет підстанції (робототехнік)

Залізо: **лише ESP32-S3-DevKitC-1 і Android-телефон**. Додаткових модулів нема.

| Папка | Що це | Статус |
|---|---|---|
| `phone_bridge/` | телефон як GNSS-сенсор: NMEA по Wi-Fi → вимір → сервер B | використовуємо |
| `substation/` | ESP32-S3 як макет підстанції: RGB-світлодіод + сторінка з відліком N₉₅ | використовуємо |
| `gnss/` | прошивка під GNSS-модуль з PPS + DS3231 (мікросекундний час) | на потім, потребує модулів |

```
телефон ──NMEA/UDP──► phone_bridge.py (ноут) ──JSON──► backend B ──verdict──► ESP32-S3 /alert
                                                                   └──────► Wazuh
```

## Що живий сенсор показує, а що ні

Телефон дає силу сигналу по супутниках і позицію, тобто `cn0_std` і `pos_jump_m`.
**Мікросекундної перевірки часу на живому сенсорі нема**: у телефона нема виходу PPS, а час
у NMEA гуляє на десятки мілісекунд. Тому `time_error_s` і `osnma_ok` завжди `null`.
Перевірка часу, N₉₅ і OSNMA показуються на записах FGI. Так і кажемо журі.

## Мережа

Найпростіше — точка доступу на телефоні, до неї під'єднати ноут і ESP32.
- ESP32-S3 бачить лише **2,4 ГГц**: на iPhone «Максимальна сумісність», на Android — діапазон 2,4 ГГц.
- Wi-Fi хакатону часто ізолює клієнтів один від одного, тоді нічого не працюватиме.
- IP ноута: `ipconfig getifaddr en0`. macOS при першому запуску спитає, чи пускати вхідні
  з'єднання для Python, — дозволити.

## 1. Телефон → `phone_bridge/`

1. Поставити на Android застосунок, що шле NMEA по UDP (наприклад, GPSd Forwarder).
   Адреса — IP ноута, порт `5005`. Телефон біля вікна, екран не гасити.
2. На ноуті:
   ```bash
   cd sensor/phone_bridge
   python3 phone_bridge.py --save phone.nmea                                 # спершу просто подивитись
   python3 phone_bridge.py --server http://<адреса B>/measurements --save phone.nmea
   ```
   Раз на секунду друкує JSON. Перші 60 фіксів `pos_jump_m = null`: усереднюється опорна точка.
3. `--save` пише сирий NMEA. Записом можна відтворити демо без телефона:
   `python3 phone_bridge.py --replay phone.nmea --rate 1 --server ...`

Формат, що летить до B:
```json
{"site_id":"phone-window","seq":61,"gnss_utc":"120000.00","time_error_s":null,
 "cn0_std":6.19,"pos_jump_m":0.02,"osnma_ok":null,"fix":true,"sats":6}
```

Для C: застосунок GnssLogger від Google пише сирі виміри з C/N0 по кожному супутнику,
а на багатьох телефонах і навігаційні повідомлення Galileo. Це реальні дані з Києва.

## 2. ESP32-S3 → `substation/`

```bash
cd sensor/substation
cp include/secrets.example.h include/secrets.h   # Wi-Fi
pio run -t upload && pio device monitor
```

У моніторі з'явиться `IP: 192.168.x.x -> http://192.168.x.x/ or http://substation.local/`.

- **Світлодіод на платі:** синій мигає — ще нема вердикту; зелений — довіряємо;
  жовтий — підозріло; червоний мигає — GNSS не довіряємо, підстанція на власному годиннику;
  червоний швидко — N₉₅ вичерпано.
- **Сторінка `http://substation.local/`:** великий вердикт і відлік N₉₅ хв:сек. Її можна
  відкрити на телефоні чи проєкторі під час питчу.
- **Кнопка BOOT** перемикає довіряємо → підозріло → не довіряємо (N₉₅ = 1 хв) → довіряємо.
  Це запасний варіант, якщо на сцені впаде мережа.
- Відлік рахує сама ESP32 на своєму кварці від моменту переходу в «не довіряємо», бо сервер
  щосекунди присилає той самий `holdover_min`.
- Якщо світлодіод не світиться, на платі ревізії v1.1 він на GPIO38: поміняти `PIN_RGB` у `include/config.h`.

### Для B

Сервер шле на `POST http://substation.local/alert` той самий JSON, що й у Wazuh (`siem_alert`).
Слати треба **і при поверненні до `trust`**, інакше макет лишиться червоним. Найпростіше —
щосекунди або на кожну зміну вердикту.

Перевірка без сервера:
```bash
curl -X POST http://substation.local/alert -d '{"verdict":"distrust","p_attack":0.99,"reasons":["osnma_fail","cusum_alarm"],"holdover_min":2}'
curl -X POST http://substation.local/alert -d '{"verdict":"trust","p_attack":0.01,"reasons":[],"holdover_min":null}'
curl http://substation.local/state
```

`GET /state` віддає стан макета в JSON з дозволом CORS, фронтенд може читати його напряму.

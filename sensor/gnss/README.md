# `sensor/gnss/` — живий сенсор (робототехнік)

ESP32-S3 + GNSS-модуль з виходом PPS + RTC DS3231. Раз на секунду (по імпульсу PPS) міряє:

| Поле | Що це | Звідки |
|---|---|---|
| `offset_ns` | фаза секундного фронту RTC відносно PPS, нс | апаратне захоплення MCPWM, 12,5 нс |
| `time_error_s` | те саме відносно першого виміру, с | для `Detector.step()` |
| `cn0_std` | розкид SNR по супутниках, дБГц | NMEA GSV |
| `pos_jump_m` | відстань від опорної точки, м | NMEA GGA |
| `osnma_ok` | `null` — модуль OSNMA не перевіряє | — |

Обидва фронти ловить апаратний таймер, а не переривання + `micros()`. Кварц самої ESP32
щосекунди калібрується по PPS, тож його похибка в `offset_ns` не потрапляє.

## Підключення (ESP32-S3-DevKitC-1)

| ESP32-S3 | Куди |
|---|---|
| GPIO18 (RX) | GNSS TX |
| GPIO17 (TX) | GNSS RX (не обов'язково) |
| GPIO4 | GNSS PPS / TIMEPULSE |
| GPIO5 | DS3231 SQW |
| GPIO8 / GPIO9 | DS3231 SDA / SCL |
| 3V3, GND | обидва модулі |

- На GNSS-модулі має бути **виведений PPS**. На багатьох платах NEO-6M він іде лише на світлодіод.
- SQW у DS3231 — відкритий стік. Внутрішня підтяжка ввімкнена, але зовнішня 4,7–10 кОм до 3V3
  краща. Ловимо спадний фронт, він різкий.
- Піни міняються в `include/config.h`.

## Збірка

```bash
cd sensor/gnss
cp include/secrets.example.h include/secrets.h   # Wi-Fi і адреса сервера B; без SSID працює лише Serial
pio run -t upload
pio device monitor
```

Платформа — pioarduino (Arduino core 3.x+ на ESP-IDF 5.x), бо потрібен новий драйвер
захоплення `driver/mcpwm_cap.h`. Перша збірка качає тулчейн, це кілька хвилин.

Нормальний старт у моніторі:
```
# DS3231 1 Hz: ok
# capture clock: 80000000 Hz
CLK,12,-312456789.125
MEAS,{"site_id":"window-sensor","seq":12,...}
```
`# no PPS for 5 s` — ще нема фіксу (антену до вікна) або не підключений PPS.

## Лог годинника для A (девіація Аллана)

Монітор з фільтром `log2file` сам пише все у `platformio-device-monitor-*.log`.
На Mac, щоб ноут не заснув посеред запису:

```bash
caffeinate -i pio device monitor
```

Мінімум 3 години, краще більше. Потім:

```bash
mkdir -p ../logs
(echo "second,offset_ns"; grep -ah '^CLK,' platformio-device-monitor-*.log | cut -d, -f2-) > ../logs/clock_log.csv
```

Це рівно той формат, який читає `math/analyze_clock.py`. Лог має бути **без розривів**:
`analyze_clock.py` вважає, що рядки йдуть через 1 с. Перевірка:

```bash
awk -F, 'NR>2 && $1!=p+1 {print "gap after", p} {p=$1}' ../logs/clock_log.csv
```

## Для B (сервер)

Сенсор шле `POST SERVER_URL` з JSON на кожну секунду:

```json
{"site_id":"window-sensor","seq":1234,"gnss_utc":"145959.00","time_error_s":-2.31e-07,
 "cn0_std":4.21,"pos_jump_m":0.84,"osnma_ok":null,"fix":true,"sats":11}
```

- `null` означає «нема даних»: `cn0_std` — менше 4 супутників, `pos_jump_m` — перші 60 с,
  поки усереднюється опорна точка, `osnma_ok` — завжди. Перед `Detector.step()` треба
  перетворити `null` на щось осмислене, інакше `None > 10.0` впаде.
- Повільний сервер не гальмує вимір: відправка йде в окремій задачі, черга на 10 вимірів.

## Для A (математика)

- `time_error_s` стартує з нуля, але частота RTC зміщена на одиниці ppm (DS3231 ±2 ppm).
  З `P = diag([1e-12, 1e-16])` у `Detector` фільтр на старті бачитиме величезні інновації
  і CUSUM спрацює на чистому небі. Для живого сенсора потрібна більша початкова дисперсія
  частоти (порядку `(1e-6)**2`) або прогрів кілька хвилин без вердикту.
- Справжні `q1, q2` для `OSCILLATORS` дасть `clock_log.csv` з цього сенсора.

⚠️ Сенсор тільки приймає. Жодних GNSS-передач.

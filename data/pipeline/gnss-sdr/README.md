# Конфіги gnss-sdr для сирих записів (роль C)

Як з сирих I/Q-записів отримати `pvt.mat` і RINEX, з яких `../fgi_to_track.py` будує
`gnss_track.csv` для `math/`. Перевірено на gnss-sdr **v0.0.22**, зібраному з вихідного коду
(пакет Ubuntu 0.0.19 ці конфіги не читає). Linux або WSL2.

## Записи й конфіги

| Конфіг | Запис | Формат | Що в ньому |
|---|---|---|---|
| `fgi_tgs_l1e1.conf` | FGI-SpoofRepo, `TG_SFMC/TGS_L1_E1.dat` (10,1 ГБ, 389 с) | 26 МГц, дійсні 8 bit (`byte`), центр 1569,03 МГц → IF 6,39 МГц | синхронний спуфінг позиції; GPS L1 + Galileo E1 |
| `texbat_ds3.conf` | TEXBAT `ds3.bin` (43 ГБ, ~430 с) | 25 МГц, комплексні int16, I/Q по черзі (`ishort`), baseband | **time push**; лише GPS L1 |
| `fgi_osnma_clean.conf` | FGI OSNMA, `OSNMA_cleandata_opensky_460s.dat` (12,2 ГБ) | як TG_SFMC | чисте небо + перевірка OSNMA |

Джерела: FGI-SpoofRepo і FGI OSNMA — Fairdata/Etsin, CC BY 4.0. TEXBAT — University of Texas,
`https://rnl-data.ae.utexas.edu/datastore/texbat/`; **автори просять дані не поширювати**,
тому ділимося лише треками й числами.

## Запуск

```bash
mkdir -p ~/spoof/run && cd ~/spoof/run
cp ~/SpoofWatch/data/pipeline/gnss-sdr/fgi_tgs_l1e1.conf .     # або інший конфіг
# у конфігу виправити SignalSource.filename на шлях до запису
gnss-sdr --config_file=./fgi_tgs_l1e1.conf > run.log 2>&1
python3 ~/SpoofWatch/data/pipeline/fgi_to_track.py --pvt pvt.mat --rinex $(ls -t *.??O | head -1) --out gnss_track.csv
```

Для TEXBAT еталонна точка невідома, тому трек будуємо з `--ref-from-first 60`.

Частину файлу (наприклад, перші 200 с TEXBAT) можна завантажити так:
`curl -r 0-19999999999 -o ds3_200s.bin https://rnl-data.ae.utexas.edu/datastore/texbat/ds3.bin`
(200 с × 25 МГц × 4 байти).

## Що треба знати

- **`samples` для `ishort` рахує I і Q окремо**: `секунди × 25e6 × 2`. Для `byte` — `секунди × 26e6`.
- **Швидкість обробки:** FGI L1+E1 ≈ 6× повільніше за реальний час (весь TG_SFMC ≈ 35 хв);
  TEXBAT (лише GPS) ≈ 5× (179 с ≈ 15 хв).
- **Дата в TEXBAT показується як 2032 рік** — перехід номера тижня GPS (запис 2012 року).
  На секунди тижня, з якими працює `fgi_to_track.py`, це не впливає.
- **OSNMA для записів 2023 року** потребує криптоматеріалу **тестової фази**, а не поточного
  з GSC (з січня 2024 діють інші ключі). Тут лежать `OSNMA_PublicKey.pem` (PKID 1, ECDSA P-256)
  і `OSNMA_MerkleTree.xml`, обидва чинні з 2023-08-03; взято з відкритого проєкту
  `github.com/Algafix/OSNMA` (`metrics/scenarios/old_town/`), ключ перетворено з XML у PEM.
  Обидва файли мають лежати в папці запуску. `GNSS-SDR.osnma_mode=replay` вимикає звірку часу
  запису з годинником комп'ютера — без цього записаний сигнал відкидається.

## Результати (28–29.11)

| Запис | Результат |
|---|---|
| TG_SFMC | 322 рядки з 347 с; атака з ~95 с; деталі — `results/before_after.md` |
| TEXBAT ds3, перші 179 с | 125 рядків; σ часу 4,3 нс; time push видно з ~125-ї секунди треку (≈163 с запису) |
| FGI OSNMA clean | ключ і Merkle tree прочитано, але **DSM-KROOT за 460 с зібрався лише на 4 блоки з 8** (супутники передавали DSM-PKR) — жодного підпису не перевірено, `osnma_ok` лишається порожнім |

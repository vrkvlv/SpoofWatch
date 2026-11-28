export type UiLang = 'uk' | 'en';

export const UI_COPY = {
  uk: {
    // Intro
    introBadge: '12th CASSINI HACKATHON · GALILEO OSNMA',
    introTitle: 'SpoofWatch',
    introSubtitle:
      'Цілісність GNSS-часу та запас автономності N₉₅ для енергомереж, 5G і портів.',
    introStartBtn: 'Почати моніторинг',
    introLaunching: 'Вхід в атмосферу…',
    introHint: 'Криптографічна перевірка Galileo E1B I/NAV OSNMA та захист від синхронного спуфінгу',

    // Top Pages Bar (СТОРІНКИ)
    pageTelemetry: 'Телеметрія & N₉₅',
    pageOsnma: 'Galileo OSNMA & ISAC',
    pageAnalytics: 'Метрики FGI & ROC',
    pageSoc: 'SOC & Wazuh SIEM',

    // Scenario & Global Actions
    runScenarioPrefix: 'Тест:',
    replayingScenario: 'Прогін FGI…',
    resetBtn: 'Скинути',
    chooseScenarioHeader: 'Сценарії: 1 реальний запис TG_SFMC + 2 моделі',
    resetAllTrusted: 'Повернути всі вузли у штатний режим',
    openOnMap: 'Відкрити на карті',
    orbitalReplayTitle: 'Космічний вхід',

    // Right Vertical Slide Rail (СЛАЙД НА КАРТУ І НАЗАД)
    slideToMapLabel: 'КАРТА ЗАГРОЗ',
    slideBackToPageLabel: 'НАЗАД НА СТОРІНКУ',
    mapHintShortcut: 'Клік або [M]',

    // Statuses & Sectors
    verdictTrust: 'ДОВІРЯЄМО',
    verdictTrustSub: 'Криптопідпис Galileo OSNMA валідний · Первинна синхронізація GNSS',
    verdictSuspicious: 'ПІДОЗРІЛО',
    verdictSuspiciousSub: 'Виявлено аномальний дрейф CUSUM · Підготуйте локальний генератор',
    verdictUntrusted: 'НЕ ДОВІРЯЄМО',
    verdictUntrustedSub: 'Підтверджено спуфінг часу · Перехід на автономний годинник (Holdover)',

    legendTrusted: 'Довіряємо',
    legendSuspicious: 'Підозріло',
    legendUntrusted: 'Не довіряємо',

    sectorGrid: 'ПІДСТАНЦІЯ',
    sectorTelecom: 'ВУЗОЛ 5G',
    sectorPort: 'МОРСЬКИЙ ПОРТ',
    sectorSensor: 'ЖИВИЙ СЕНСОР',

    navAll: 'Усі',
    navGrid: 'Енерго',
    navTelecom: '5G',
    navPort: 'Порти',
    navSensor: 'Сенсор',

    // Telemetry Page
    leftTelemetryTitle: 'Інспектор вузлів',
    leftTelemetryDesc:
      'Оберіть підстанцію, базову станцію 5G або порт, щоб перевірити довіру до GNSS-часу та запас автономної роботи N₉₅.',
    metricAttackProb: 'Ймовірність атаки P(attack)',
    metricHoldover: 'Автономний запас N₉₅',
    metricHoldoverSub: (tol: string) => `95% довірчий інтервал до межі ${tol} мкс`,
    metricClockOffset: 'Зсув шкали часу Δt',
    evidenceTitle: 'Криптографічні та фізичні докази',
    recommendationTitle: 'Дія для чергового оператора',
    rtcEngaged: 'РЕЗЕРВ RTC УВІМКНЕНО',

    coneTitle: 'Конус похибки годинника Калмана та межа N₉₅',
    coneMean: 'Прогноз Калмана',
    coneP95: 'Верхня межа 95%',
    coneAxisY: 'Похибка (µs)',
    coneAxisX: 'Час у режимі Holdover (хв) →',
    coneSafeMargin: 'Гарантований запас:',

    // OSNMA & ISAC Page
    leftOsnmaTitle: 'Конвеєр Galileo OSNMA',
    leftOsnmaDesc:
      'Автентифікація навігаційних повідомлень E1B (1575.42 МГц) через відкладені ключі TESLA та підписи ECDSA / HMAC-SHA-256.',
    osnmaStreamTitle: 'Сузір’я Galileo E1B I/NAV · Верифікація підкадрів',
    isacMatrixTitle: 'Міжоператорська матриця ISAC (Енергетика · 5G · Порти)',

    // Analytics & ROC Page
    leftAnalyticsTitle: 'Валідація TG_SFMC (347 с)',
    leftAnalyticsDesc:
      'Порівняння звичайного GNSS-приймача та SpoofWatch на реальних I/Q записах Фінського інституту геопросторових досліджень (FGI).',
    operatingPointLabel: 'Робоча точка порогу LLR (чутливість SOC)',
    beforeTitle: 'Звичайний приймач (Без захисту)',
    afterTitle: 'Зі SpoofWatch (OSNMA + Калман + CUSUM)',
    rocTitle: 'Модельна крива чутливості (ілюстративна, не статистика FGI)',

    // SOC & SIEM Page
    leftSocTitle: 'Сенсор SOC & Wazuh SIEM',
    leftSocDesc:
      'Кожна радіочастотна атака на час автоматично перетворюється на структурований JSON-алерт для SIEM разом із плейбуком реагування.',
    feedTitle: 'Хронологічний потік подій безпеки',
    feedNewest: 'Нові зверху',
    feedHint: 'Клікніть подію для фокусу',
    siemPayloadTitle: 'Живий пакет Wazuh SIEM Webhook (JSON)',

    // Map View
    sharedPictureTitle: 'Спільна картина загроз (ISAC)',
    sharedPictureSub: 'Кореляція атак між операторами критичної інфраструктури',
    presetUkraine: 'Вся Україна',
    presetKyiv: 'Київський кластер',
    presetBlackSea: 'Чорне море',
    presetFocus: 'На вузол',
  },
  en: {
    introBadge: '12th CASSINI HACKATHON · GALILEO OSNMA',
    introTitle: 'SpoofWatch',
    introSubtitle:
      'GNSS time-integrity verification & autonomous holdover margin (N₉₅) for Grid, 5G, and Ports.',
    introStartBtn: 'Launch Console',
    introLaunching: 'Entering atmosphere…',
    introHint: 'Cryptographic Galileo E1B I/NAV OSNMA verification & synchronous spoofing defense',

    pageTelemetry: 'Telemetry & N₉₅',
    pageOsnma: 'Galileo OSNMA & ISAC',
    pageAnalytics: 'FGI Metrics & ROC',
    pageSoc: 'SOC & Wazuh SIEM',

    runScenarioPrefix: 'Run:',
    replayingScenario: 'Replaying FGI…',
    resetBtn: 'Reset',
    chooseScenarioHeader: 'Scenarios: 1 Real TG_SFMC Replay + 2 Simulated Models',
    resetAllTrusted: 'Reset All Nodes to Nominal Trusted Sky',
    openOnMap: 'Open on Map',
    orbitalReplayTitle: 'Orbital Intro',

    slideToMapLabel: 'THREAT MAP',
    slideBackToPageLabel: 'BACK TO WORKSPACE',
    mapHintShortcut: 'Click or [M]',

    verdictTrust: 'TRUST',
    verdictTrustSub: 'Galileo OSNMA Authenticated · Primary GNSS Discipline Safe',
    verdictSuspicious: 'SUSPICIOUS',
    verdictSuspiciousSub: 'Abnormal CUSUM Clock Drift · Pre-arm Local Oscillator',
    verdictUntrusted: 'DO NOT TRUST',
    verdictUntrustedSub: 'GNSS Time Spoofing Confirmed · Failover to Holdover Clock',

    legendTrusted: 'Trusted',
    legendSuspicious: 'Suspicious',
    legendUntrusted: 'Do Not Trust',

    sectorGrid: 'GRID SUBSTATION',
    sectorTelecom: '5G TELECOM NODE',
    sectorPort: 'MARITIME PORT',
    sectorSensor: 'LIVE SENSOR',

    navAll: 'All',
    navGrid: 'Grid',
    navTelecom: '5G',
    navPort: 'Ports',
    navSensor: 'Sensor',

    leftTelemetryTitle: 'Infrastructure Nodes',
    leftTelemetryDesc:
      'Select a substation, 5G grandmaster, or port terminal to inspect real-time GNSS trust and N₉₅ autonomous holdover reserve.',
    metricAttackProb: 'Attack Probability P(attack)',
    metricHoldover: 'Autonomous Holdover N₉₅',
    metricHoldoverSub: (tol: string) => `95% CI until ${tol} µs tolerance breach`,
    metricClockOffset: 'Clock Offset Δt',
    evidenceTitle: 'Cryptographic & Physical Evidence',
    recommendationTitle: 'Operator Action Directive',
    rtcEngaged: 'RTC HOLDOVER ENGAGED',

    coneTitle: 'Kalman Clock Error Cone & N₉₅ Threshold',
    coneMean: 'Kalman Mean',
    coneP95: '95% Upper Bound',
    coneAxisY: 'Error (µs)',
    coneAxisX: 'Autonomous Holdover Time (min) →',
    coneSafeMargin: 'Safe margin:',

    leftOsnmaTitle: 'Galileo OSNMA Pipeline',
    leftOsnmaDesc:
      'E1B (1575.42 MHz) I/NAV authentication via delayed TESLA key chains, DSM-KROOT, and HMAC-SHA-256 MAC tags.',
    osnmaStreamTitle: 'Galileo E1B I/NAV Constellation · Subframe Verification',
    isacMatrixTitle: 'Cross-Operator ISAC Matrix (Grid · 5G · Maritime)',

    leftAnalyticsTitle: 'TG_SFMC Validation (347 s)',
    leftAnalyticsDesc:
      'Benchmark comparison of a standard GNSS timing receiver vs. SpoofWatch on raw I/Q recordings from FGI Finland.',
    operatingPointLabel: 'LLR Threshold Operating Point (SOC Sensitivity)',
    beforeTitle: 'Legacy GNSS Receiver (Unprotected)',
    afterTitle: 'With SpoofWatch (OSNMA + Kalman + CUSUM)',
    rocTitle: 'Illustrative Sensitivity Curve (Model — Not FGI ROC)',

    leftSocTitle: 'SOC Sensor & Wazuh SIEM',
    leftSocDesc:
      'Every RF timing anomaly is translated into an actionable MITRE ICS JSON webhook for SOC analysts.',
    feedTitle: 'Chronological Security Event Stream',
    feedNewest: 'Newest first',
    feedHint: 'Click event to focus node',
    siemPayloadTitle: 'Live Wazuh SIEM Webhook Payload (JSON)',

    sharedPictureTitle: 'Shared Threat Picture (ISAC)',
    sharedPictureSub: 'Multi-operator GNSS time-integrity correlation',
    presetUkraine: 'All Ukraine',
    presetKyiv: 'Kyiv Cluster',
    presetBlackSea: 'Black Sea',
    presetFocus: 'Focus Node',
  },
} as const;

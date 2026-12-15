/* Настройки помощника: все числа, которые может поменять владелец продукта, в одном месте.
   Браузер: window.HelperSettings, Node: module.exports. */
(function (root) {
  'use strict';

  var settings = {
    // Делитель НДС России для цен «с НДС»: вход без НДС = цена / 1,22
    vatDivisor: 1.22,
    // НБРБ даёт курс российского рубля за 100 RUB
    rateScale: 100,
    // Доставка Москва и МО → Беларусь, BYN/т по общему тоннажу заявки.
    // Ставка — по наибольшему порогу, до которого дотянул тоннаж; меньше наименьшего
    // порога ставки нет, доставку уточнить у снабжения
    deliveryRates: [
      { fromTons: 10, rate: 80 },
      { fromTons: 5, rate: 160 }
    ],
    // Цена старше стольких дней помечается «цена устарела, проверьте»
    priceStaleDays: 7,
    // Кнопка «Найти на mc.ru». Пока шаблона поиска нет, открывается mcUrl, а название
    // позиции копируется в буфер. Шаблон — ссылка поиска mc.ru, где вместо запроса
    // стоит {query}: тогда кнопка сразу ищет позицию. Формат пришлёт менеджер из Беларуси
    mcUrl: 'https://mc.ru/',
    mcSearchUrl: '',
    // Общая папка Google Диска со спецпредложениями и прайсом МС — как настроить,
    // в docs/google-drive-setup.md. ID папки — часть ссылки после /folders/.
    // Client ID не секретный, его можно держать здесь
    driveFolderId: '1yQMJHaXY56Np24u0ArqkvH0YWhYnSdO-',
    googleClientId: '688524205342-5lnjvjfr2r8dimgnmvb42g81ovlogjfr.apps.googleusercontent.com',
    // СП старше стольких дней помечается «старое» и в расчёт цены не идёт (видно подсказкой)
    offerStaleDays: 7,
    // Браузер не сверялся с папкой Диска дольше стольких часов — красное «обновите источники перед расчётом»
    sourcesStaleHours: 12,
    // Экран «СП дешевле прайса МС» (решено Андреем 2026-12-15): позиции меньше dealsMinTons тонн скрыты,
    // от dealsPriorityTons — первыми в списке; выгода — от dealsMinBenefitPct % от цены Металл Сервиса
    dealsMinTons: 1,
    dealsPriorityTons: 3,
    dealsMinBenefitPct: 10,
    // Доставка во входе на этом экране — процент от входа (в среднем на 20 т), у СП и у МС одинаковый
    dealsDeliveryPct: 5,
    // История заявок на устройстве менеджера (решено Андреем 2026-12-15): столько последних заявок хранится
    historyMax: 50
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = settings;
  else root.HelperSettings = settings;
})(this);

/* Настройки помощника: все числа, которые может поменять владелец продукта, в одном месте.
   Браузер: window.HelperSettings, Node: module.exports. */
(function (root) {
  'use strict';

  var settings = {
    // Делитель НДС России для цен «с НДС»: вход без НДС = цена / 1,22
    vatDivisor: 1.22,
    // НБРБ даёт курс российского рубля за 100 RUB
    rateScale: 100
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = settings;
  else root.HelperSettings = settings;
})(this);

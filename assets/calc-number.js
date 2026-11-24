(function(){
  'use strict';

  // Correct representation error at a decimal boundary before truncating toward zero.
  function truncateFixed(value, digits){
    const number = Number(value);
    const scale = 10 ** digits;
    const scaled = number * scale;
    if(!Number.isFinite(scaled)) return number.toFixed(digits);
    const nearest = Math.round(scaled);
    const tolerance = Math.min(1e-7, Math.abs(scaled) * Number.EPSILON * 2);
    const units = Math.abs(scaled - nearest) <= tolerance ? nearest : Math.trunc(scaled);
    return (units / scale).toFixed(digits);
  }

  window.SakeCalcNumber = { truncateFixed };
})();

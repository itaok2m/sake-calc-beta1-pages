(function(){
  'use strict';

  const key = 'sakeCalc.htmlSplit.tm2Candidate.v2.session';

  function clearForSource(tool){
    try{
      const raw = sessionStorage.getItem(key);
      if(!raw) return;
      const source = JSON.parse(raw)?.source;
      if(String(source?.toolKey || '').startsWith(tool + ':')) sessionStorage.removeItem(key);
    }catch(_err){}
  }

  window.SakeCalcTm2Draft = { key, clearForSource };
})();

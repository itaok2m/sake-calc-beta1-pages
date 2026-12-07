(function(){
  'use strict';

  const profiles = window.SakeBrewProfiles;
  const book = window.SakeBrewBook;
  const stages = ['酒母', '初添', '仲添', '留添'];
  const tome = stages.indexOf('留添');
  const lotKg = 10;
  const sum = values => values.reduce((total, value) => total + value, 0);
  const pct = (part, whole) => Number.isFinite(part) && Number.isFinite(whole) && whole > 0 ? part / whole * 100 : null;
  const $ = id => document.getElementById(id);
  const formats = [0,1,2].map(digits => new Intl.NumberFormat('ja-JP',{
    minimumFractionDigits:digits, maximumFractionDigits:digits
  }));
  const number = (value,digits = 0) => Number.isFinite(value) ? formats[digits].format(value) : '—';
  const percent = value => Number.isFinite(value) ? number(value,2) + '%' : '—';
  const fieldId = (name, index) => `brew-${name}-${index}`;
  const read = id => $(id).valueAsNumber;

  function allocateLots(lots, weights){
    const weightTotal = sum(weights);
    const exact = weights.map(weight => lots * weight / weightTotal);
    const output = exact.map(Math.floor);
    const order = exact.map((value, index) => ({index, remainder:value - output[index]}))
      .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    const left = lots - sum(output);
    for(const entry of order.slice(0, left)) output[entry.index] += 1;
    return output;
  }

  function allocateKoji(stageLots, kojiRates, requested, manual){
    const ideals = stageLots.map((lots, index) => lots * kojiRates[index] / 100);
    const min = stageLots.map((lots, index) => manual[index] ?? (kojiRates[index] === 100 ? lots : 0));
    const max = stageLots.map((lots, index) => manual[index] ?? (kojiRates[index] === 0 ? 0 : lots));
    const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
    const final = ideals.map((ideal, index) => clamp(Math.floor(ideal), min[index], max[index]));
    const target = clamp(requested, sum(min), sum(max));
    const increment = Math.sign(target - sum(final));
    for(let remaining = Math.abs(target - sum(final)); remaining > 0; remaining -= 1){
      let best = -1;
      let lowestCost = Infinity;
      for(let index = 0; index < final.length; index += 1){
        const next = final[index] + increment;
        if(next < min[index] || next > max[index]) continue;
        const cost = (next - ideals[index]) ** 2 - (final[index] - ideals[index]) ** 2;
        if(cost < lowestCost){
          best = index;
          lowestCost = cost;
        }
      }
      final[best] += increment;
    }
    return final;
  }

  function recipeRatios(profile){
    const main = profile.stages.slice(0, stages.length);
    const mainRice = sum(main.map(stage => stage.rice));
    const rows = main.map(stage => ({
      rice: pct(stage.rice, mainRice),
      koji: pct(stage.koji, stage.rice),
      kake: pct(stage.rice - stage.koji, stage.rice),
      water: pct(stage.water, stage.rice)
    }));
    const fourth = profile.stages[stages.length];
    const water = sum(profile.stages.map(stage => stage.water)) + (profile.otherWater ?? 0);
    return {
      rows,
      koji: pct(sum(profile.stages.map(stage => stage.koji)), profile.totalRice),
      mainKoji: pct(sum(main.map(stage => stage.koji)), mainRice),
      mainWater: pct(sum(main.map(stage => stage.water)), mainRice),
      allWater: pct(water, profile.totalRice),
      fourthRice: pct(fourth?.rice, profile.totalRice),
      fourthWater: pct(fourth?.water, profile.totalRice),
      otherWater: pct(profile.otherWater, profile.totalRice),
      maturation: profile.maturation,
      runoff: profile.runoff
    };
  }

  function getProfile(selectId){
    return profiles.find(profile => profile.id === $(selectId).value);
  }

  // 自蔵の原表1件を1票として扱う。4号／9号の共通表は1件。
  const families = {
    ordinary: ['ru', 'wo'],
    ginjo: ['ro', 'ni', 'ho', 'to', 'chi'],
    junmai: ['i5', 'i1', 'i6', 'ha', 'ri', 'nu13', 'nu14'],
    daiginjo: ['he']
  };

  function median(values){
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function familyRatios(members){
    const samples = members.map(recipeRatios);
    const rows = stages.map((_, i) => {
      const middle = key => median(samples.map(sample => sample.rows[i][key]));
      return {rice: middle('rice'), koji: middle('koji'), water: middle('water')};
    });
    return {rows, otherWater: median(samples.map(sample => sample.otherWater))};
  }

  function bookRatios(pattern){
    const totalParts = sum(pattern.rice);
    const rows = pattern.rice.map((parts,i) => ({
      rice: pct(parts,totalParts),
      koji: pct(book.kojiWari[i],10 + book.kojiWari[i]),
      water: book.trialWater[i]
    }));
    return {rows, otherWater:0};
  }

  let defaults;
  const keys = ['rice', 'kake', 'koji', 'water'];
  const headings = {rice:'総米', kake:'掛米', koji:'麹米', water:'汲水'};
  const fourth = stages.length;
  const extra = fourth + 1;
  const footer = extra + 1;
  const labels = [...stages, '四段', 'その他の水', '合計'];
  const edits = labels.map(() => ({}));
  const whole = value => Number.isSafeInteger(value) && value >= 0;
  const measured = value => whole(value) ? value : NaN;
  const unit = key => key === 'water' ? 'L' : 'kg';
  const freezeControl = i => $(fieldId('transfer', i));
  let lastWork;
  let washDraft;

  function loadProfile(){
    const choice = $('brew-family').value;
    const family = families[choice];
    const pattern = book.patterns[choice];
    const members = family ? family.map(id => profiles.find(profile => profile.id === id)) : [];
    const profile = choice === 'individual' ? getProfile('brew-profile') : null;
    const ratios = profile ? recipeRatios(profile) : pattern ? bookRatios(pattern) : familyRatios(members);
    const printed = profile?.stages.slice(0,stages.length);
    const weights = pattern ? pattern.rice : allocateLots(10000,ratios.rows.map(row => row.rice));
    defaults = {
      weights, weightTotal:sum(weights), rows:ratios.rows, extra:ratios.otherWater ?? 0,
      printed, printedRice:printed && sum(printed.map(row => row.rice)), profile
    };
    const basis = referenceRows(100, 0, 0, 100).slice(0, fourth);
    $('brew-basis-rows').innerHTML = basis.map((row,i) => `<tr><th scope="row">${stages[i]}</th>`
      +keys.map(key => `<td>${number(row[key],2)}</td>`).join('')+'</tr>').join('');
    stages.forEach((_,i) => { $(fieldId('override',i)).value = ''; });
    $('brew-individual').hidden = !profile;
    $('brew-original-table').hidden = !profile;
    $('brew-source-extra').hidden = !profile;
    $('brew-fourth-source').hidden = true;
    $('brew-source-link').hidden = true;
    if(pattern){
      $('brew-profile-note').textContent = '酒母・添・仲・留の白米比 ' + pattern.rice.join('：')
        + '。割麹は' + book.kojiWari.join('・') + '割、汲水は普通速醸を想定。留は130〜150％の中間、'
        + book.trialWater[tome] + '％で試算します。';
      $('brew-source-note').textContent = '酒造本 第6章「醪」95〜96頁、第6-1・6-2表と本文から組み合わせた試算。'
        + pattern.name + 'の傾向は' + pattern.character + '。汲水歩合（各仕込の総米比）は酒母・添・仲・留の順に'
        + book.trialWater.join('・') + '％。酒母歩合は米の比から計算します。';
      updatePlan();
      return;
    }
    if(family){
      $('brew-profile-note').textContent = members.length === 1
        ? '自蔵2025BY・参考1件（8号）。' : '自蔵2025BY・' + members.length + '配合の中央値を基に算出。';
      $('brew-source-note').textContent = '対象：' + members.map(member => member.name).join('、')
        + '。各表の段別歩合を同じ重みで集計。米配分は合計100％に調整し、四段は別に計画します。';
      updatePlan();
      return;
    }
    const originalFourth = profile.stages[stages.length];
    const source = $('brew-fourth-source');
    if(originalFourth && (originalFourth.rice || originalFourth.water)){
      source.textContent = `原表の四段　四段米 ${number(originalFourth.rice)} kg ／ 四段の汲水 ${number(originalFourth.water)} L`;
      source.hidden = false;
    }
    $('brew-profile-note').textContent =
      `${profile.source || '自蔵2025BYの計画配合'}　総米 ${number(profile.totalRice)} kg ／ 麹米÷総米 ${percent(ratios.koji)} ／ 留までの汲水÷留までの米 ${percent(ratios.mainWater)}`;
    const link = $('brew-source-link');
    link.hidden = !profile.url;
    if(profile.url) link.href = profile.url;
    else link.removeAttribute('href');
    $('brew-source-note').textContent = profile.note || '自蔵の2025BY製造方法表。';
    const names = [...stages, '四段'];
    const tableRow = (name,stage) => `<tr><th scope="row">${name}</th><td>${number(stage.rice)}</td><td>${number(stage.rice-stage.koji)}</td><td>${number(stage.koji)}</td><td>${number(stage.water)}</td></tr>`;
    const recorded = totals(profile.stages.map(row => amounts(row.rice-row.koji,row.koji,row.water)));
    $('brew-source-rows').innerHTML = profile.stages.map((stage,i) => tableRow(names[i],stage)).join('')
      + tableRow('仕込区分の計',recorded);
    $('brew-source-extra').textContent = profile.otherWater == null
      ? 'その他の水は原表に独立した記載がありません。' : 'その他の水 ' + number(profile.otherWater) + ' L';
    updatePlan();
  }

  function totals(rows){
    return Object.fromEntries(keys.map(key => [key, sum(rows.map(row => row[key]))]));
  }

  function amounts(kake, koji, water){
    return {rice:kake + koji, kake, koji, water};
  }

  // Keep the rounded sum and give the remaining units to the largest fractions.
  function wholeUnits(values){
    const exact = values.map(value => Number.isFinite(value) ? value : 0);
    const units = exact.map(Math.floor);
    const order = exact.map((value, index) => ({index, fraction:value - units[index]}))
      .sort((a,b) => b.fraction - a.fraction || a.index - b.index);
    for(const {index} of order.slice(0, Math.round(sum(exact)) - sum(units))) units[index]++;
    return units.map((value,i) => Number.isFinite(values[i]) ? value : NaN);
  }

  function referenceRows(total, fourthRice, fourthWater, mainRice){
    const rows = defaults.rows.map((rates, i) => {
      if(defaults.printed){
        const row = defaults.printed[i];
        const scale = mainRice / defaults.printedRice;
        return amounts((row.rice-row.koji)*scale, row.koji*scale, row.water*scale);
      }
      const rice = mainRice * defaults.weights[i] / defaults.weightTotal;
      const koji = rice * (rates.koji || 0) / 100;
      return amounts(rice - koji, koji, rice * (rates.water || 0) / 100);
    });
    rows.push(amounts(fourthRice, 0, fourthWater), amounts(0, 0, Number((total * defaults.extra / 100).toFixed(6))));
    return rows;
  }

  function initialPlan(reference){
    const main = reference.slice(0, fourth);
    const stageUnits = wholeUnits(main.map(row => row.rice));
    const kojiRates = main.map(row => pct(row.koji,row.rice) || 0);
    const kojiUnits = allocateKoji(stageUnits, kojiRates, Math.round(sum(main.map(row => row.koji))), stages.map(() => null));
    return [...main.map((row,i) => amounts(stageUnits[i] - kojiUnits[i], kojiUnits[i], row.water)),
      ...reference.slice(fourth)];
  }

  const washNames = ['各仕込の汲水歩合に合わせる案', '留までの汲水量を保つ案'];

  function washPlans(reference, mainRice){
    const main = reference.slice(0, fourth);
    const availableLots = Math.floor(mainRice / lotKg);
    const remainder = mainRice % lotKg;
    const manual = stages.map((_,i) => {
      const input = $(fieldId('override',i));
      input.max = availableLots * lotKg;
      return !input.validity.badInput && input.value === '' ? null : input.valueAsNumber / lotKg;
    });
    const invalid = manual.findIndex((value,i) => value !== null && (!whole(value) || value > availableLots || value > 0 && main[i].rice === 0));
    if(invalid >= 0) return {error: stages[invalid]+'の麹米は、配分できる範囲内で10 kg刻みの数を入力してください。'};
    const fixedLots = sum(manual.map(value => value ?? 0));
    if(fixedLots > availableLots) return {error: '指定した麹米が、留までに10 kg刻みで配分できる米を超えています。'};
    const weights = main.flatMap((row,i) => [row.kake, manual[i] === null ? row.koji : 0]);
    const fallback = allocateLots(availableLots - fixedLots, weights);
    // Always include a feasible allocation, even if a manual input is far from the reference.
    const nearby = (value, defaultLots, limit) => [...new Set([defaultLots, Math.floor(value) - 1,
      Math.floor(value), Math.ceil(value), Math.ceil(value) + 1])].filter(lots => lots >= 0 && lots <= limit).sort((a,b) => a - b);
    const options = main.map((row,i) => {
      const carry = i === tome ? remainder : 0;
      const kakeLots = row.kake > 0 ? nearby((row.kake - carry) / lotKg, fallback[i*2], availableLots - fixedLots) : [0];
      const kojiLots = manual[i] !== null ? [manual[i]] : row.koji > 0 ? nearby(row.koji / lotKg, fallback[i*2+1], availableLots - fixedLots) : [0];
      return kakeLots.flatMap(kake => kojiLots.map(koji => {
        const draft = amounts(kake * lotKg + carry, koji * lotKg, 0);
        draft.water = draft.rice * (pct(row.water,row.rice) ?? 0) / 100;
        const riceDiff = pct(draft.rice - row.rice, mainRice);
        const kojiDiff = row.rice === 0 ? 0 : draft.rice === 0 ? 100 : pct(draft.koji,draft.rice) - pct(row.koji,row.rice);
        return {lots:kake + koji, draft, riceScore:riceDiff ** 2, kojiScore:(kojiDiff ** 2) * row.rice / mainRice};
      }));
    });
    const target = totals(main);
    const desiredWater = Math.round(target.water);
    const best = [null,null];
    const maxRemaining = options.map((_,i) => sum(options.slice(i+1).map(entries => Math.max(...entries.map(entry => entry.lots)))));
    const minRemaining = options.map((_,i) => sum(options.slice(i+1).map(entries => Math.min(...entries.map(entry => entry.lots)))));
    const picked = [];
    function evaluate(riceScore, kojiScore, koji, water){
      const rawWater = picked.map(row => row.water);
      const baseScore = riceScore + kojiScore + pct(koji - target.koji, mainRice) ** 2;
      for(let rule = 0; rule < best.length; rule++){
        if(best[rule] && baseScore >= best[rule].score) continue;
        if(rule === 1 && water === 0 && desiredWater > 0) continue;
        const liters = wholeUnits(rule === 0 || water === 0 ? rawWater : rawWater.map(value => value * desiredWater / water));
        const localWaterScore = sum(liters.map((value,i) => {
          const before = pct(main[i].water,main[i].rice);
          const after = pct(value,picked[i].rice);
          return before === null || after === null ? 0 : (after - before) ** 2 * main[i].rice / mainRice;
        }));
        const score = baseScore + localWaterScore + pct(sum(liters) - target.water, mainRice) ** 2;
        if(!best[rule] || score < best[rule].score) best[rule] = {
          score, rows:picked.map((row,i) => ({...row, water:liters[i]}))
        };
      }
    }
    function search(i, lots, riceScore, kojiScore, koji, water){
      if(i === options.length){
        evaluate(riceScore, kojiScore, koji, water);
        return;
      }
      for(const item of options[i]){
        const left = lots - item.lots;
        if(left < minRemaining[i] || left > maxRemaining[i]) continue;
        picked[i] = item.draft;
        search(i+1, left, riceScore + item.riceScore, kojiScore + item.kojiScore, koji + item.draft.koji, water + item.draft.water);
      }
    }
    search(0, availableLots, 0, 0, 0, 0);
    const plans = best.map(option => option?.rows);
    const same = plans[0] && plans[1] && plans[0].every((row,i) => keys.every(key => row[key] === plans[1][i][key]));
    if(same) plans[1] = null;
    return {plans, same, remainder};
  }

  function workingRows(initial){
    const rows = initial.map((base,i) => {
      const edit = edits[i];
      let kake = edit.kake ?? base.kake;
      let koji = edit.koji ?? base.koji;
      if(edit.rice !== undefined){
        if(edit.kake !== undefined) koji = measured(edit.rice) - measured(kake);
        else kake = measured(edit.rice) - measured(koji);
      }
      const row = amounts(measured(kake), measured(koji), base.water);
      if(i < fourth && row.rice !== base.rice) row.water = row.rice * (defaults.rows[i].water || 0) / 100;
      if(edit.water !== undefined) row.water = measured(edit.water);
      return row;
    });
    // A manually entered liter amount is never a candidate for a rounding adjustment.
    const usesAutoWater = i => i !== fourth && edits[i].water === undefined;
    const liters = wholeUnits(rows.map((row,i) => usesAutoWater(i) ? row.water : 0));
    return rows.map((row,i) => ({...row, water:usesAutoWater(i) ? liters[i] : row.water}));
  }

  function recordQuantity(i, key, value){
    const edit = edits[i];
    const row = lastWork[i];
    if(key === 'water'){
      edit.water = value;
    }else if(key === 'rice'){
      edit.rice = value;
      edit.koji = row.koji;
      delete edit.kake;
    }else{
      const other = key === 'koji' ? 'kake' : 'koji';
      if(freezeControl(i).checked){
        delete edit[other]; // The other component is the balance of this row's fixed total.
      }else if(edit.rice !== undefined){
        edit[other] = row[other];
        delete edit.rice;
      }
      edit[key] = value;
    }
  }

  function balanceShares(){
    const remaining = read('brew-total') - totals(lastWork).rice;
    const kake = lastWork[tome].kake + remaining;
    if(freezeControl(tome).checked || !whole(kake)){
      const message = freezeControl(tome).checked
        ? '留添の「振替」を解除すると、留の掛米で調整できます。' : '留の掛米だけでは超過分を引けません。ほかの区分の米も調整してください。';
      showMessage('brew-error', message);
      return;
    }
    recordQuantity(tome, 'kake', kake);
    updatePlan();
  }

  function difference(value, base, suffix = ''){
    if(!Number.isFinite(value) || !Number.isFinite(base)) return '—';
    const rounded = Number((value - base).toFixed(2));
    return (rounded > 0 ? '+' : '') + number(rounded || 0, 2) + suffix;
  }

  function showMessage(id, message){
    const el = $(id);
    el.textContent = message;
    el.hidden = !message;
  }

  function inputId(i, key){
    if(i < fourth) return fieldId('qty-'+key, i);
    if(i === fourth && (key === 'rice' || key === 'water')) return 'brew-fourth-'+key;
    if(i === extra && key === 'water') return 'brew-other-water';
    return null;
  }

  // Only the figures change during typing. The fields and their focus stay in place.
  function buildWorkTable(){
    const table = $('brew-work-table');
    labels.forEach((label,i) => {
      const transfer = i < fourth ? `<label class="brew-transfer"><input type="checkbox" id="${fieldId('transfer',i)}" data-transfer="${i}" aria-label="${label}の総米を固定して掛米と麹米を振替">振替</label>` : '';
      const cells = keys.map(key => {
        const id = inputId(i,key);
        if(!id) return `<td><strong id="${fieldId('value-'+key,i)}"></strong></td>`;
        const fromSetup = i === fourth;
        const attrs = fromSetup ? 'value="0"' : `data-stage="${i}" data-quantity="${key}"`;
        const name = fromSetup && key === 'rice' ? '四段米' : label+'の'+headings[key];
        const release = key === 'water' && !fromSetup
          ? `<button type="button" class="brew-release" data-release="${i}" id="${fieldId('release',i)}" aria-label="${name}の固定を解除して自動配分に戻す" hidden>固定を解除</button>` : '';
        return `<td><input type="number" min="0" step="1" inputmode="numeric" id="${id}" ${attrs} aria-label="${name}（${unit(key)}）">${release}</td>`;
      }).join('');
      const ratioLines = [
        ['overall','全体比',''], ['local','区分比',''],
        ['ref','配合どおり','brew-reference'], ['ref-overall','全体比','brew-reference'],
        ['ref-local','区分比','brew-reference'], ['diff','配合との差','brew-reference brew-difference'],
        ['diff-overall','全体比の差','brew-reference'], ['diff-local','区分比の差','brew-reference'],
        ['initial','初期案','brew-reference brew-adjustment'], ['manual','手調整の増減','brew-reference brew-adjustment']
      ];
      const detailRows = ratioLines.filter(([id]) => i !== footer || !id.includes('local')).map(([id,title,classes]) =>
        `<tr id="${fieldId(id,i)}" class="brew-figure-line ${classes}"><th scope="row">${title}</th><td></td><td></td><td></td><td></td></tr>`);
      const tag = i === footer ? 'tfoot' : 'tbody';
      table.insertAdjacentHTML('beforeend', `<${tag} id="${fieldId('row',i)}" aria-label="${label}">
        <tr class="brew-quantity-line"><th scope="row"><strong>${label}</strong>${transfer}</th>${cells}</tr>${detailRows.join('')}</${tag}>`);
    });
  }

  function putLine(i, id, values, format){
    const cells = $(fieldId(id,i)).cells;
    keys.forEach((key,col) => {
      const value = format(values[key], key);
      if(cells[col+1].textContent !== value) cells[col+1].textContent = value;
    });
  }

  function drawWorkRow(i, work, initial, target, total, compare, source){
    const group = $(fieldId('row',i));
    const locked = i < fourth && freezeControl(i).checked;
    const totalRow = i === footer;
    keys.forEach(key => {
      const id = inputId(i,key);
      if(!id){
        $(fieldId('value-'+key,i)).textContent = number(work[key]);
        return;
      }
      const input = $(id);
      if(i !== fourth && input !== source){
        const value = edits[i][key] ?? work[key];
        const text = Number.isFinite(value) ? String(value) : '';
        if(input.value !== text) input.value = text;
      }
      if(i < fourth && key === 'rice') input.readOnly = locked;
      const invalidSplit = i < fourth && edits[i].rice !== undefined && !whole(work.rice) &&
        (key === 'rice' || edits[i][key] !== undefined && key !== 'water');
      const invalid = input.validity.badInput || input.value !== '' && !whole(input.valueAsNumber) || invalidSplit ||
        (i === fourth || edits[i][key] !== undefined) && input.value === '';
      input.setAttribute('aria-invalid', invalid ? 'true' : 'false');
      if(key === 'water' && i !== fourth) $(fieldId('release',i)).hidden = edits[i].water === undefined;
    });
    const overall = v => percent(pct(v,total));
    putLine(i, 'overall', work, overall);
    if(!totalRow) putLine(i, 'local', work, v => percent(pct(v,work.rice)));
    if(!compare) return;
    putLine(i, 'ref', target, v => number(v,2));
    putLine(i, 'ref-overall', target, overall);
    if(!totalRow) putLine(i, 'ref-local', target, v => percent(pct(v,target.rice)));
    putLine(i, 'diff', work, (v,key) => difference(v,target[key]));
    putLine(i, 'diff-overall', work, (v,key) => difference(pct(v,total),pct(target[key],total),' pt'));
    if(!totalRow) putLine(i, 'diff-local', work, (v,key) => difference(pct(v,work.rice),pct(target[key],target.rice),' pt'));
    const adjusted = keys.some(key => Number.isFinite(work[key]) && Number.isFinite(initial[key]) && work[key] !== initial[key]);
    group.classList.toggle('brew-adjusted', adjusted);
    if(adjusted){
      putLine(i, 'initial', initial, v => number(v));
      putLine(i, 'manual', work, (v,key) => difference(v,initial[key]));
    }
  }

  function suggestedFourth(total){
    const profile = defaults.profile;
    const row = profile?.stages[fourth];
    if(!row || (!row.rice && !row.water)) return null;
    return {
      rice: Math.round(total * row.rice / profile.totalRice),
      water: Math.round(total * row.water / profile.totalRice)
    };
  }

  function drawBookGuide(work, usable){
    const main = work.slice(0,fourth);
    const used = totals(main);
    const mainRice = usable ? used.rice : NaN;
    $('brew-guide-basis').textContent = usable
      ? `留までの作業量　総米 ${number(mainRice)} kg ／ 麹米 ${number(used.koji)} kg ／ 汲水 ${number(used.water)} L`
      : '作業量を入力すると、留までの歩合を表示します。';
    $('brew-guide-moto').textContent = percent(pct(main[0].rice,mainRice));
    $('brew-guide-koji').textContent = percent(pct(used.koji,mainRice));
    $('brew-guide-water').textContent = percent(pct(used.water,mainRice));
    main.forEach((row,i) => {
      const koji = usable ? pct(row.koji,row.kake) : null;
      const water = usable ? pct(row.water,row.rice) : null;
      $(fieldId('guide-wari',i)).textContent = koji == null ? '—' : number(koji/10,2)+'割';
      $(fieldId('guide-stage-water',i)).textContent = percent(water);
      $(fieldId('three-stage-rice',i)).textContent = percent(pct(row.rice,mainRice));
      $(fieldId('three-stage-koji',i)).textContent = percent(usable ? pct(row.koji,row.rice) : null);
      $(fieldId('three-stage-water',i)).textContent = percent(water);
    });
  }

  function updatePlan(source){
    const total = read('brew-total');
    const enabled = $('brew-fourth-enabled').checked;
    const fourthRice = enabled ? measured(read('brew-fourth-rice')) : 0;
    const fourthWater = enabled ? measured(read('brew-fourth-water')) : 0;
    const totalOK = whole(total) && total > 0 && total <= 1000000;
    const mainRice = totalOK && fourthRice < total ? total - fourthRice : NaN;
    const totalBasis = totalOK ? total : NaN;
    const fourthButton = $('brew-apply-fourth');
    const suggested = suggestedFourth(totalBasis);
    fourthButton.hidden = !suggested;
    if(suggested){
      fourthButton.disabled = !totalOK || suggested.rice >= total;
      fourthButton.textContent = totalOK
        ? `原表の比率で四段を設定（米 ${number(suggested.rice)} kg・汲水 ${number(suggested.water)} L）`
        : '原表の比率で四段を設定';
    }
    const reference = referenceRows(totalBasis, fourthRice, fourthWater, mainRice);
    const setupError = !totalOK ? '仕込総米を1〜1,000,000 kgの整数で入力してください。' :
      !Number.isFinite(fourthRice) ? '四段米は0 kg以上の整数で入力してください。' :
      !Number.isFinite(mainRice) ? '四段米は仕込総米より少なくし、留までの米を確保してください。' : '';
    const base = setupError ? [...stages.map(() => amounts(NaN,NaN,NaN)), ...reference.slice(fourth)] : initialPlan(reference);
    const work = workingRows(base);
    lastWork = work;
    const initialLiters = wholeUnits(base.map(row => row.water));
    const initial = base.map((row,i) => ({...row, water:initialLiters[i]}));
    const used = totals(work);
    const compare = $('brew-show-exact').checked;
    $('brew-fourth-fields').hidden = !enabled;
    $(fieldId('row',fourth)).hidden = !enabled;
    $('brew-work-table').classList.toggle('brew-with-reference', compare);
    $('brew-diff-note').hidden = !compare;
    work.forEach((row,i) => {
      if(i !== fourth || enabled) drawWorkRow(i,row,initial[i],reference[i],totalBasis,compare,source);
    });
    drawWorkRow(footer,used,totals(initial),totals(reference),totalBasis,compare,source);
    const gap = totalBasis - used.rice;
    const status = $('brew-share-total');
    const ready = !setupError && Number.isFinite(gap);
    status.dataset.state = !ready ? 'input' : gap === 0 ? 'ok' : gap > 0 ? 'under' : 'over';
    const report = !ready ? '米の配分を入力中' : gap === 0 ? '配分完了　残り 0 kg' :
      gap > 0 ? '未配分　あと '+number(gap)+' kg' : '配分超過　'+number(-gap)+' kg';
    status.textContent = report+' ｜ 配分済み '+number(used.rice)+' kg ／ 仕込総米 '+number(totalBasis)+' kg';
    const balance = $('brew-balance');
    balance.disabled = !ready || gap === 0;
    balance.textContent = ready && gap !== 0 && !freezeControl(tome).checked && whole(work[tome].kake + gap)
      ? (gap > 0 ? '留の掛米に '+number(gap)+' kg 足す' : '留の掛米を '+number(-gap)+' kg 減らす')
      : '残量を留の掛米で調整';
    const mainWork = totals(work.slice(0,fourth));
    const workSummary = $('brew-work-summary');
    workSummary.hidden = !Number.isFinite(mainWork.rice) || !Number.isFinite(mainWork.water);
    const summary = (label, row) => label+' '+number(row.rice)+' kg ／ 麹米 '+number(row.koji)+' kg（'+percent(pct(row.koji,row.rice))+'） ／ 汲水 '+number(row.water)+' L（'+percent(pct(row.water,row.rice))+'）';
    const withExtra = enabled || work[extra].water > 0;
    $('brew-work-main').textContent = summary('留まで',mainWork);
    $('brew-work-all').hidden = !withExtra || !Number.isFinite(used.water);
    $('brew-work-all').textContent = summary('仕込全体',used);
    const riceProblem = work.slice(0,fourth).findIndex(row => !whole(row.rice));
    const waterProblem = work.findIndex(row => !whole(row.water));
    const error = setupError ||
      (riceProblem >= 0 ? labels[riceProblem]+'の総米・掛米・麹米を確認してください。掛米と麹米が0 kg以上になる整数を入力します。' : '') ||
      (waterProblem >= 0 ? labels[waterProblem]+'の汲水は0 L以上の整数で入力してください。' : '');
    showMessage('brew-error',error);
    if($('brew-book-guide').open) drawBookGuide(work,!error);
    $('brew-total').setAttribute('aria-invalid', totalOK ? 'false' : 'true');
    if(enabled && setupError && totalOK) $('brew-fourth-rice').setAttribute('aria-invalid','true');
    washDraft = null;
    if($('brew-wash-fold').open){
      const washError = setupError || (!whole(fourthWater) ? '四段の汲水は0 L以上の整数で入力してください。' : '');
      const wash = washError ? {error:washError} : washPlans(reference,mainRice);
      showMessage('brew-wash-error',wash.error || '');
      $('brew-results').hidden = !!wash.error;
      if(!wash.error){
        washDraft = wash.plans;
        drawWash(wash,reference,mainRice);
      }
    }
  }

  function drawWash(wash, reference, mainRice){
    const {plans, same, remainder} = wash;
    const source = reference.slice(0, fourth);
    const format = (value, key) => number(value, whole(value) ? 0 : 2)+' '+unit(key);
    const describe = (row, base, isTotal) => {
      const add = (title, key) => {
        const change = base && Math.abs(row[key] - base[key]) >= 0.005 ? '（'+difference(row[key],base[key],' '+unit(key))+'）' : '';
        const cls = base && base[key] > 0 && row[key] === 0 ? ' class="brew-wash-warning"' : '';
        return '<span'+cls+'>'+title+' '+format(row[key],key)+change+'</span>';
      };
      const riceShare = isTotal ? '' : '<small>留までの米比 '+percent(pct(row.rice,mainRice))+'</small>';
      return '<td>'+add('総米','rice')+riceShare+'<br>'+add('掛米','kake')+'<br>'+add('麹米','koji')
        +'<small>麹米 ÷ 総米 '+percent(pct(row.koji,row.rice))+'</small>'
        +'<small>麹米 ÷ 掛米 '+percent(pct(row.koji,row.kake))+'</small><br>'+add('汲水','water')
        +'<small>汲水 ÷ 総米 '+percent(pct(row.water,row.rice))+'</small></td>';
    };
    const rows = [...source, totals(source)];
    $('brew-wash-rows').innerHTML = rows.map((row,i) => {
      const total = i === fourth;
      return `<tr${total?' class="brew-wash-sum"':''}><th scope="row">${total?'留までの合計':stages[i]}</th>`
        +describe(row,null,total)+plans.filter(Boolean).map(plan => describe(total ? totals(plan) : plan[i],row,total)).join('')
        +'</tr>';
    }).join('');
    $('brew-wash-total-heading').hidden = !plans[1];
    $('brew-adopt-stage').hidden = !plans[0];
    $('brew-adopt-total').hidden = !plans[1];
    $('brew-same-wash').hidden = !same;
    $('brew-wash-overwrite').hidden = !edits.slice(0,fourth).some(edit => Object.keys(edit).length);
    const notes = [];
    if(remainder) notes.push('端数 '+number(remainder)+' kgは留添の掛米に含めます。');
    if(plans.some(plan => plan?.some((row,i) => row.koji === 0 && source[i].koji > 0))) notes.push('元の配合から麹米が0 kgになった欄を強調しています。');
    if(!plans[1] && !same) notes.push('留までの汲水量を保つ案は、この配分では計算できません。');
    $('brew-carry').textContent = notes.join(' ');
    $('brew-carry').hidden = notes.length === 0;
  }

  function adoptWash(index){
    const plan = washDraft?.[index];
    if(!plan) return;
    if(defaults.extra > 0 && edits[extra].water === undefined && whole(lastWork[extra].water)){
      edits[extra].water = lastWork[extra].water;
    }
    plan.forEach((row,i) => {
      edits[i] = {kake:row.kake, koji:row.koji, water:row.water};
      freezeControl(i).checked = false;
    });
    $('brew-adoption').textContent = washNames[index]+'を作業表に反映しました。';
    $('brew-adoption').hidden = false;
    updatePlan();
    $('brew-work-title').focus();
  }

  function delta(a, b){
    if(a === null || b === null) return '—';
    const change = Number((b-a).toFixed(2));
    if(change === 0) return '0 pt';
    return (change > 0 ? '+' : '') + number(change,2) + ' pt';
  }

  function renderComparison(){
    const a = recipeRatios(getProfile('brew-compare-a'));
    const b = recipeRatios(getProfile('brew-compare-b'));
    const row = (label, left, right) => `<tr>
      <th scope="row">${label}</th><td>${percent(left)}</td><td>${percent(right)}</td>
      <td class="${left !== null && right !== null && Math.abs(right-left)>=0.005 ? 'brew-delta' : ''}">${delta(left, right)}</td></tr>`;
    const table = (title, rows) => `<div><table class="brew-compare">
      <caption>${title}</caption>
      <thead><tr><th scope="col">指標</th><th scope="col">A</th><th scope="col">B</th><th scope="col">差</th></tr></thead>
      <tbody>${rows.join('')}</tbody></table></div>`;
    $('brew-compare-summary').innerHTML = [
      row('酒母総米 ÷ 留までの総米', a.rows[0].rice, b.rows[0].rice),
      row('留添の米 ÷ 留までの米', a.rows[tome].rice, b.rows[tome].rice),
      row('留までの麹米 ÷ 留までの総米', a.mainKoji, b.mainKoji),
      row('全麹米 ÷ 四段込みの総米', a.koji, b.koji),
      row('留までの汲水 ÷ 留までの米', a.mainWater, b.mainWater)
    ].join('');

    const indicators = [
      ['rice', 'この仕込区分の総米 ÷ 留までの米'], ['koji', '麹米 ÷ この仕込区分の総米'],
      ['kake', '掛米 ÷ この仕込区分の総米'], ['water', '汲水 ÷ この仕込区分の総米']
    ];
    const sections = stages.map((stage, index) =>
      table(stage, indicators.map(([key, label]) => row(label, a.rows[index][key], b.rows[index][key]))));
    sections.push(table('全体と製造見込', [
      row('原表に記載の全汲水 ÷ 総米', a.allWater, b.allWater),
      row('四段米（総米比）', a.fourthRice, b.fourthRice),
      row('四段の汲水（総米比）', a.fourthWater, b.fourthWater),
      row('その他の水（総米比）', a.otherWater, b.otherWater),
      row('熟成歩合', a.maturation, b.maturation),
      row('たれ歩合', a.runoff, b.runoff)
    ]));
    $('brew-compare-body').innerHTML = sections.join('');
  }

  buildWorkTable();
  for(const [id,pattern] of Object.entries(book.patterns)){
    $('brew-book-options').append(new Option(pattern.name+'（'+pattern.rice.join('：')+'）',id));
  }
  const waterNotes = ['普通速醸110％・高温糖化150〜180％','85〜100％（標準90％、湧き進め型は高め）','標準120％','130〜150％'];
  $('brew-guide-stages').innerHTML = stages.map((stage,i) => `<tr><th scope="row">${stage}</th>
    <td><strong id="${fieldId('guide-wari',i)}"></strong><small>目安 ${book.kojiWari[i]}割</small></td>
    <td><strong id="${fieldId('guide-stage-water',i)}"></strong><small>${waterNotes[i]}</small></td></tr>`).join('');
  const threeStageGuide = book.threeStageGuide;
  $('brew-three-stage-guide').innerHTML = stages.map((stage,i) => `<tr><th scope="row">${stage}</th>
    ${['rice','koji','water'].map(key => `<td><strong id="${fieldId('three-stage-'+key,i)}"></strong>
      <small>${threeStageGuide[key][i]}</small></td>`).join('')}</tr>`).join('');
  $('brew-stages').innerHTML = stages.map((stage,index)=>`<fieldset class="brew-stage"><legend>${stage}</legend><div>
      <label class="brew-override">10 kg初期案の麹米（kg）
        <input type="number" min="0" step="10" inputmode="numeric" id="${fieldId('override', index)}"
          aria-label="${stage}の麹米指定（kg）" placeholder="自動">
      </label>
    </div>
  </fieldset>`).join('');
  const categories = Array.from(new Set(profiles.map(profile => profile.category)));
  for(const [selectId, initial] of [['brew-profile', 'i5'], ['brew-compare-a', 'wo'], ['brew-compare-b', 'ho']]){
    const select = $(selectId);
    for(const category of categories){
      const group = document.createElement('optgroup');
      group.label = profiles.some(profile => profile.category === category && profile.source) ? category : '自蔵2025BY・' + category;
      for(const profile of profiles.filter(profile => profile.category === category)){
        group.append(new Option(profile.name, profile.id));
      }
      select.append(group);
    }
    select.value = initial;
  }
  const screen = document.querySelector('.brew');
  screen.addEventListener('input', event => {
    const input = event.target;
    if(input.type !== 'number') return;
    if(input.dataset.quantity) recordQuantity(Number(input.dataset.stage),input.dataset.quantity,input.valueAsNumber);
    updatePlan(input);
  });
  screen.addEventListener('change', event => {
    const input = event.target;
    if(input.dataset.transfer !== undefined){
      const i = Number(input.dataset.transfer);
      const row = lastWork[i];
      if(input.checked && !whole(row.rice)){
        input.checked = false;
        showMessage('brew-error',stages[i]+'の米の入力をそろえてから振替を選んでください。');
        return;
      }
      if(input.checked) recordQuantity(i,'rice',row.rice);
      else if(whole(row.rice)){
        Object.assign(edits[i],{kake:row.kake, koji:row.koji});
        delete edits[i].rice;
      }
    }
    if(input.type === 'checkbox') updatePlan();
  });
  screen.addEventListener('click', event => {
    const button = event.target.closest('button[data-release]');
    if(!button) return;
    const i = Number(button.dataset.release);
    delete edits[i].water;
    updatePlan();
    $(inputId(i,'water')).focus();
  });
  document.querySelector('.brew-jump').addEventListener('click', () => {
    $('brew-wash-fold').open = true;
  });
  $('brew-wash-fold').addEventListener('toggle', () => { if($('brew-wash-fold').open) updatePlan(); });
  $('brew-book-guide').addEventListener('toggle', () => { if($('brew-book-guide').open) updatePlan(); });
  $('brew-apply-fourth').addEventListener('click', () => {
    const suggested = suggestedFourth(read('brew-total'));
    if(!suggested || $('brew-apply-fourth').disabled) return;
    $('brew-fourth-enabled').checked = true;
    $('brew-fourth-rice').value = suggested.rice;
    $('brew-fourth-water').value = suggested.water;
    updatePlan();
  });
  $('brew-family').addEventListener('change', loadProfile);
  $('brew-profile').addEventListener('change', loadProfile);
  $('brew-adopt-stage').addEventListener('click', () => adoptWash(0));
  $('brew-adopt-total').addEventListener('click', () => adoptWash(1));
  $('brew-reset').addEventListener('click', () => {
    $('brew-adoption').hidden = true;
    edits.forEach((_,i) => { edits[i] = {}; });
    stages.forEach((_,i) => {
      freezeControl(i).checked = false;
    });
    updatePlan();
  });
  $('brew-balance').addEventListener('click', balanceShares);
  $('brew-compare-a').addEventListener('change', renderComparison);
  $('brew-compare-b').addEventListener('change', renderComparison);
  const nav = document.querySelector('.tool-nav');
  if(nav && typeof ResizeObserver === 'function'){
    new ResizeObserver(() => {
      screen.style.setProperty('--brew-nav-height',nav.offsetHeight+'px');
    }).observe(nav);
  }
  loadProfile();
  renderComparison();
})();

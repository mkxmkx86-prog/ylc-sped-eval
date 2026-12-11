// 評鑑規則引擎：依「學校班型＋學制」從 data/rules.json 算出應填清單與每一項的適用狀態。
// 2026-12-10 起採幼兒園基礎評鑑模式：不計分，只判定符合／不符合／不適用（全部符合才通過）。
// 這裡只有邏輯，所有適用條件都來自 rules.json，不可在此寫死。
// 瀏覽器（ES module）與 Node 都能用。

/**
 * 學校基本資料（班型）格式：
 * {
 *   levels: { elementary: true, junior: false, senior: false, vocational: false },
 *     // 學制可複選；縣立高中的高中部也評（2026-12-11）；vocational＝設有高中服務群科（3-5 才要評）
 *   disability: { self_contained: 0, resource: 1, itinerant: 0 },  // 身障類各班型班數
 *   gifted: { resource: 0, itinerant: 0 },                         // 資優類各班型班數
 *   disabled_students: 5,      // 身心障礙學生人數（受評學年度）
 *   twice_exceptional: 0       // 雙重特殊需求學生人數
 * }
 * 學校班型由承辦在後台設定（學校端只能看、不能改）。
 * 未設特殊教育班 = 身障、資優班數全部為 0。
 */
export function deriveFlags(p) {
  const d = p.disability || {}, g = p.gifted || {}, lv = p.levels || {};
  const hasSC = (d.self_contained || 0) > 0;
  const hasRI = (d.resource || 0) > 0 || (d.itinerant || 0) > 0;
  const hasDis = hasSC || hasRI;
  const hasGifted = (g.resource || 0) > 0 || (g.itinerant || 0) > 0;
  return {
    has_disability_class: hasDis,
    has_self_contained: hasSC,
    has_resource_or_itinerant: hasRI,
    has_gifted: hasGifted,
    no_special_class: !hasDis && !hasGifted,
    has_disabled_students: hasDis || (p.disabled_students || 0) > 0,
    has_twice_exceptional: (p.twice_exceptional || 0) > 0,
    is_elementary_only: !!lv.elementary && !lv.junior && !lv.senior,
    has_vocational: !!lv.senior && !!lv.vocational,
  };
}

export function scoreProfileKey(flags) {
  if (flags.no_special_class) return 'no_special_class';
  if (flags.has_disability_class) return 'special_class';
  return 'gifted_only';
}

// 條件字串：名稱、!名稱、以 | 串接表示「或」
export function evalCond(expr, flags) {
  return expr.split('|').some(term => {
    term = term.trim();
    const neg = term.startsWith('!');
    const name = neg ? term.slice(1) : term;
    if (!(name in flags)) throw new Error(`rules.json 用了未定義的條件：${name}`);
    return neg ? !flags[name] : !!flags[name];
  });
}

/**
 * 產生該校應填清單。每個效標的 status：
 *   required    應填（要上傳或勾免檢附、要自評，委員要判定）
 *   auto_exempt 依班型自動「免檢附／不適用」（學校不用填，委員不用判定）
 *   optional    未設特教班學校的非核心題：免檢附／不適用（灰色顯示）
 *   excluded    非本校班型或高中專屬題：免檢附／不適用（灰色顯示）
 * 後三種學校端一律顯示為灰色、鎖定，並寫出理由。
 */
export function buildChecklist(rules, profile) {
  const flags = deriveFlags(profile);
  const key = scoreProfileKey(flags);
  const items = [];

  for (const c of rules.criteria) {
    const item = { code: c.code, type: c.type, evidence_source: c.evidence_source, status: 'required', reason: null, tracks: [] };

    if (!c.applies_to.includes(key)) {
      item.status = key === 'no_special_class' ? 'optional' : 'excluded';
      item.reason = c.exclude_reason || rules.profile_exclude_reason[key];
      items.push(item); continue;
    }
    const auto = (c.auto_exempt || []).find(a => evalCond(a.if, flags));
    if (auto) {
      item.status = 'auto_exempt'; item.reason = auto.reason;
      items.push(item); continue;
    }

    if (c.type === 'dual') {
      const base = {
        disability: flags.has_disability_class || flags.no_special_class,
        gifted: flags.has_gifted,
      };
      for (const t of Object.keys(base).filter(t => base[t])) {
        const ok = evalCond(c.track_conditions[t], flags);
        item.tracks.push({
          track: t,
          status: ok ? 'required' : 'auto_exempt',
          reason: ok ? null : (c.track_exempt_reason?.[t] || '本校無此班型'),
        });
      }
      if (item.tracks.length && item.tracks.every(t => t.status === 'auto_exempt')) {
        item.status = 'auto_exempt'; item.reason = item.tracks[0].reason;
      }
    } else {
      item.tracks.push({ track: 'shared', status: 'required', reason: null });
    }
    items.push(item);
  }

  const n = st => items.filter(i => i.status === st).length;
  return {
    flags, profileKey: key, profileLabel: rules.profiles[key],
    items,
    counts: { required: n('required'), auto_exempt: n('auto_exempt'), optional: n('optional'), excluded: n('excluded'),
              exempt: items.length - n('required') },
  };
}

/** 這一項是否「本校適用、要判定」（不含任何免檢附） */
export const isActive = it => it.status === 'required';
/** 免檢附／不適用（依班型或條件，學校不用填）的狀態 */
export const isExemptStatus = st => st === 'auto_exempt' || st === 'optional' || st === 'excluded';

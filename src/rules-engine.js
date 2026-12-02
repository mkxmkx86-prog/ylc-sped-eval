// 評鑑規則引擎：依「學校班型＋學制」從 data/rules.json 算出應填清單與配分。
// 這裡只有邏輯，所有分數與條件都來自 rules.json，不可在此寫死。
// 瀏覽器（ES module）與 Node 都能用。

/**
 * 學校基本資料（班型）格式：
 * {
 *   levels: { elementary: true, junior: false, senior: false },   // 學制，可複選（國中小兩者皆勾）
 *   disability: { self_contained: 0, resource: 1, itinerant: 0 },  // 身障類各班型班數
 *   gifted: { resource: 0, itinerant: 0 },                         // 資優類各班型班數
 *   disabled_students: 5,      // 身心障礙學生人數（受評學年度）
 *   twice_exceptional: 0       // 雙重特殊需求學生人數
 * }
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
    is_senior: !!lv.senior,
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
 * 產生該校應填清單。
 * 每個效標的 status：
 *   required    應填（要上傳、要自評）
 *   auto_exempt 系統自動「免檢附／不適用」，自動計分
 *   optional    可自主上傳，不計分（未設特教班學校的非核心題）
 *   excluded    不在該校清單內（不計分、不顯示為待辦）
 */
export function buildChecklist(rules, profile, opts = {}) {
  const flags = deriveFlags(profile);
  const key = scoreProfileKey(flags);
  const seniorMode = opts.seniorMode || rules.settings.senior_vocational_counts.assume_for_preview;
  const items = [];

  for (const c of rules.criteria) {
    const pts = c.points[key];
    const item = { code: c.code, type: c.type, evidence_source: c.evidence_source, points: 0, status: 'required', reason: null, tracks: [] };

    if (pts === null || pts === undefined) {
      item.status = key === 'no_special_class' ? 'optional' : 'excluded';
      items.push(item); continue;
    }
    if (c.type === 'senior_vocational' && seniorMode === 'A' && !flags.is_senior) {
      item.status = 'excluded'; item.reason = '國中小不適用（方案 A：不計入）';
      items.push(item); continue;
    }

    item.points = pts;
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
      const active = Object.keys(base).filter(t => base[t]);
      for (const t of active) {
        const share = active.length > 1 ? pts * c.dual_split[t] : pts;
        const ok = evalCond(c.track_conditions[t], flags);
        item.tracks.push({
          track: t, points: share,
          status: ok ? 'required' : 'auto_exempt',
          reason: ok ? null : (c.track_exempt_reason?.[t] || '本校無此班型'),
        });
      }
      if (item.tracks.length && item.tracks.every(t => t.status === 'auto_exempt')) {
        item.status = 'auto_exempt'; item.reason = item.tracks[0].reason;
      }
    } else {
      item.tracks.push({ track: 'shared', points: pts, status: 'required', reason: null });
    }
    items.push(item);
  }

  const scored = items.filter(i => i.status === 'required' || i.status === 'auto_exempt');
  const criteriaPoints = scored.reduce((s, i) => s + i.points, 0);
  const formPoints = rules.self_eval_form_points[key];
  return {
    flags, profileKey: key, profileLabel: rules.score_profiles[key], seniorMode,
    items,
    counts: {
      required: items.filter(i => i.status === 'required').length,
      auto_exempt: items.filter(i => i.status === 'auto_exempt').length,
      optional: items.filter(i => i.status === 'optional').length,
      excluded: items.filter(i => i.status === 'excluded').length,
      scored: scored.length,
    },
    criteriaPoints, formPoints,
    maxScore: criteriaPoints + formPoints,
    fullScore: rules.full_score,
  };
}

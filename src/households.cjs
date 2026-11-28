const { alternatives, toEnglish, normalizeHindi, variantKey, suffixKey } = require('./names.cjs');
const roleOf = value => ({ पिता:'Father', Father:'Father', पति:'Husband', Husband:'Husband', माता:'Mother', Mother:'Mother' })[value] || '';
const houseOf = value => {
  const house = String(value || '').replace(/[०-९]/g, c => '०१२३४५६७८९'.indexOf(c)).trim().replace(/[.,;ः]+$/g,'');
  if (!/^\d+(?:[/-][\p{L}\p{N}]+)?$/u.test(house) || /^0+(?:$|[/-])/.test(house)) return '';
  return house.replace(/^0+(?=\d)/,'');
};
const unique = values => [...new Set(values.filter(Boolean))];

function enrichResult(source) {
  if (source.enrichmentVersion === 3) return source;
  const records = source.records.map((r, index) => ({ ...r, recordId: `R${index + 1}`,
    nameEnglish: toEnglish(r.name), nameAliases: alternatives(r.name), relativeEnglish: toEnglish(r.relative),
    relativeAliases: alternatives(r.relative), householdId:'', contextAliases:[], links:[], linkReview:[] }));
  const groups = new Map(), households = [];
  for (const record of records) {
    const house = houseOf(record.house);
    if (!house) continue;
    const scope = [record.sourceId || record.sourceSha256 || '', record.ward || '', record.part || '', record.section || ''].join('|');
    const key = `${scope}|${house}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  for (const members of groups.values()) {
    members.sort((a,b) => a.page - b.page);
    const runs = [];
    for (const record of members) {
      const last = runs.at(-1);
      // Without a printed section, distant repeats of a house number stay separate.
      if (!last || (!record.section && record.page - last.at(-1).page > 1)) runs.push([record]); else last.push(record);
    }
    for (const run of runs) {
      const household = { id:`H${households.length + 1}`, house:houseOf(run[0].house),
        sourceId:run[0].sourceId || '', sourceFile:run[0].sourceFile || '',
        ward:run[0].ward || '', part:run[0].part || '', section:run[0].section || '',
        members:run.map(r => r.recordId), references:[], status:'Provisional address group; not a confirmed family' };
      households.push(household);
      for (const record of run) record.householdId = household.id;
      const references = new Map();
      for (const record of run) {
        const role = roleOf(record.relation);
        if (!role || !record.relative) continue;
        const key = `${role}|${normalizeHindi(record.relative)}`;
        if (!references.has(key)) references.set(key, { role, name:record.relative, nameEnglish:record.relativeEnglish, mentionedBy:[] });
        references.get(key).mentionedBy.push(record.recordId);
        const others = run.filter(other => other !== record && normalizeHindi(other.name));
        let tier = 'exact Hindi name';
        let candidates = others.filter(other => normalizeHindi(record.relative) === normalizeHindi(other.name));
        if (!candidates.length) {
          tier = 'constrained Hindi spelling variant';
          candidates = others.filter(other => variantKey(record.relative).length >= 3 && variantKey(record.relative) === variantKey(other.name));
        }
        if (!candidates.length) {
          tier = 'weaker match with an omitted Chand/Lal/Kumar suffix';
          candidates = others.filter(other => suffixKey(record.relative).length >= 3 && suffixKey(record.relative) === suffixKey(other.name));
        }
        const plausible = candidates.filter(other => {
          if (['Father','Mother'].includes(role) && record.age && other.age &&
            (other.age - record.age < 14 || other.age - record.age > 80)) {
            record.linkReview.push(`${other.recordId}: printed ${role.toLowerCase()} name matches but ages conflict`); return false;
          }
          return true;
        });
        for (const other of plausible) record.links.push({ target:other.recordId, role,
          status:plausible.length === 1 ? 'Candidate' : 'Ambiguous', confirmed:false,
          reason:`Printed ${role.toLowerCase()} name: ${tier} within the same printed house; location and identity require review` });
      }
      household.references = [...references.values()];
    }
  }
  // A printed spouse/parent can be listed under a different mohalla. Keep address
  // groups separate and propose only exact, same-PDF/ward/house name links.
  const sourceOf=r=>r.sourceId || r.sourceSha256 || source.sourceSha256 || '';
  for(const record of records) {
    const role=roleOf(record.relation),house=houseOf(record.house);
    if(!role || !house || !record.section || !record.ward || record.links.some(link=>link.role===role))continue;
    const matches=records.filter(other=>other!==record && other.section && other.section!==record.section &&
      sourceOf(other)===sourceOf(record) && String(other.ward)===String(record.ward) && String(other.part || '')===String(record.part || '') &&
      houseOf(other.house)===house && normalizeHindi(other.name)===normalizeHindi(record.relative));
    const plausible=matches.filter(other=>{
      if(['Father','Mother'].includes(role) && record.age>=18 && other.age>=18 &&
        (other.age-record.age<14 || other.age-record.age>80)) {
        record.linkReview.push(`${other.recordId}: cross-mohalla parent name matches but printed ages conflict`);return false;
      }
      return true;
    });
    for(const other of plausible)record.links.push({target:other.recordId,role,crossSection:true,
      status:plausible.length===1?'Candidate':'Ambiguous',confirmed:false,
      reason:`Printed ${role.toLowerCase()} name matches exactly in the same PDF, ward and printed house number, but in a different mohalla. Addresses remain separate; family identity requires review${other.age && other.age<18?'; target printed age is unreadable or implausible':''}`});
  }
  const byId = new Map(records.map(r => [r.recordId,r]));
  // Reject parent cycles before using any candidate to expand search spellings.
  const reaches = (from, target, seen = new Set()) => {
    if (from === target) return true;
    if (seen.has(from)) return false; seen.add(from);
    return byId.get(from).links.filter(l => ['Father','Mother'].includes(l.role)).some(l => reaches(l.target,target,seen));
  };
  const cycles = new Set();
  for (const r of records) for (const link of r.links) if (['Father','Mother'].includes(link.role) && reaches(link.target,r.recordId)) cycles.add(link);
  for (const link of cycles) { link.status = 'Conflict'; link.reason += '; parent cycle detected'; }
  for (const record of records) for (const link of record.links.filter(l => l.status === 'Candidate' && ['Father','Mother','Husband'].includes(l.role))) {
    const target = byId.get(link.target);
    // Context adds search alternatives only. Source names and display spellings stay intact.
    for (const value of link.crossSection ? [] : alternatives(record.relative)) {
      if (!target.contextAliases.some(a => a.value === value && a.sourceRecordId === record.recordId))
        target.contextAliases.push({ value, sourceRecordId:record.recordId, sourceField:'relative', status:'Provisional', reason:link.reason });
      if (!target.nameAliases.includes(value)) target.nameAliases.push(value);
    }
    if(!link.crossSection)record.relativeAliases = unique([...record.relativeAliases, ...alternatives(target.name)]);
    const inverse = { target:record.recordId, role:link.role === 'Husband' ? 'Spouse' : 'Child', status:'Candidate', crossSection:Boolean(link.crossSection),confirmed:false, reason:link.reason };
    target.links.push(inverse);
  }
  return { ...source, schemaVersion:2, enrichmentVersion:3, records, households,
    enrichmentNotice:'English spellings and alternatives are generated search aids. Household groups and relationship links are provisional; no records are merged or source names corrected.' };
}
module.exports = { enrichResult, houseOf };

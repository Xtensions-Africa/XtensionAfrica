// Countries, regions, beats and story types used across the network.

// [code, name, region, AllAfrica feed slug, extra match terms (demonyms, cities)]
export const COUNTRIES = [
  ["DZ", "Algeria", "North", "algeria", "Algerian|Algiers"],
  ["EG", "Egypt", "North", "egypt", "Egyptian|Cairo|Alexandria"],
  ["LY", "Libya", "North", "libya", "Libyan|Tripoli|Benghazi"],
  ["MR", "Mauritania", "North", "mauritania", "Mauritanian|Nouakchott"],
  ["MA", "Morocco", "North", "morocco", "Moroccan|Rabat|Casablanca"],
  ["TN", "Tunisia", "North", "tunisia", "Tunisian|Tunis"],
  ["BJ", "Benin", "West", "benin", "Beninese|Cotonou|Porto-Novo"],
  ["BF", "Burkina Faso", "West", "burkinafaso", "Burkinabe|Burkinabè|Ouagadougou"],
  ["CV", "Cabo Verde", "West", "capeverde", "Cape Verde|Cape Verdean|Praia"],
  ["CI", "Côte d'Ivoire", "West", "cotedivoire", "Cote d'Ivoire|Ivory Coast|Ivorian|Abidjan|Yamoussoukro"],
  ["GM", "Gambia", "West", "gambia", "Gambian|Banjul"],
  ["GH", "Ghana", "West", "ghana", "Ghanaian|Accra|Kumasi|Tamale"],
  ["GW", "Guinea-Bissau", "West", "guineabissau", "Guinea Bissau|Bissau"],
  ["GN", "Guinea", "West", "guinea", "Guinean|Conakry"],
  ["LR", "Liberia", "West", "liberia", "Liberian|Monrovia"],
  ["ML", "Mali", "West", "mali", "Malian|Bamako"],
  ["NE", "Niger", "West", "niger", "Nigerien|Niamey"],
  ["NG", "Nigeria", "West", "nigeria", "Nigerian|Abuja|Lagos|Kano|Port Harcourt"],
  ["SN", "Senegal", "West", "senegal", "Senegalese|Dakar"],
  ["SL", "Sierra Leone", "West", "sierraleone", "Sierra Leonean|Freetown"],
  ["TG", "Togo", "West", "togo", "Togolese|Lomé|Lome"],
  ["BI", "Burundi", "Central", "burundi", "Burundian|Bujumbura|Gitega"],
  ["CM", "Cameroon", "Central", "cameroon", "Cameroonian|Yaoundé|Yaounde|Douala"],
  ["CF", "Central African Republic", "Central", "centralafricanrepublic", "Bangui|Centrafrique"],
  ["TD", "Chad", "Central", "chad", "Chadian|N'Djamena|Ndjamena"],
  ["CG", "Congo-Brazzaville", "Central", "congo_brazzaville", "Republic of Congo|Republic of the Congo|Brazzaville"],
  ["CD", "DR Congo", "Central", "congo_kinshasa", "DRC|Democratic Republic of Congo|Democratic Republic of the Congo|Congolese|Kinshasa|Goma|Congo"],
  ["GQ", "Equatorial Guinea", "Central", "equatorialguinea", "Equatoguinean|Malabo"],
  ["GA", "Gabon", "Central", "gabon", "Gabonese|Libreville"],
  ["ST", "São Tomé and Príncipe", "Central", "saotomeandprincipe", "Sao Tome"],
  ["KM", "Comoros", "East", "comoros", "Comorian|Moroni"],
  ["DJ", "Djibouti", "East", "djibouti", "Djiboutian"],
  ["ER", "Eritrea", "East", "eritrea", "Eritrean|Asmara"],
  ["ET", "Ethiopia", "East", "ethiopia", "Ethiopian|Addis Ababa|Tigray|Amhara"],
  ["KE", "Kenya", "East", "kenya", "Kenyan|Nairobi|Mombasa"],
  ["MG", "Madagascar", "East", "madagascar", "Malagasy|Antananarivo"],
  ["MU", "Mauritius", "East", "mauritius", "Mauritian|Port Louis"],
  ["RW", "Rwanda", "East", "rwanda", "Rwandan|Kigali"],
  ["SC", "Seychelles", "East", "seychelles", "Seychellois|Victoria, Seychelles"],
  ["SO", "Somalia", "East", "somalia", "Somali|Mogadishu|Somaliland|Puntland"],
  ["SS", "South Sudan", "East", "southsudan", "South Sudanese|Juba"],
  ["SD", "Sudan", "East", "sudan", "Sudanese|Khartoum|Darfur|El Fasher"],
  ["TZ", "Tanzania", "East", "tanzania", "Tanzanian|Dar es Salaam|Dodoma|Zanzibar"],
  ["UG", "Uganda", "East", "uganda", "Ugandan|Kampala"],
  ["AO", "Angola", "Southern", "angola", "Angolan|Luanda"],
  ["BW", "Botswana", "Southern", "botswana", "Gaborone|Motswana|Batswana"],
  ["SZ", "Eswatini", "Southern", "swaziland", "Swaziland|Swazi|Mbabane"],
  ["LS", "Lesotho", "Southern", "lesotho", "Basotho|Maseru"],
  ["MW", "Malawi", "Southern", "malawi", "Malawian|Lilongwe|Blantyre"],
  ["MZ", "Mozambique", "Southern", "mozambique", "Mozambican|Maputo|Cabo Delgado"],
  ["NA", "Namibia", "Southern", "namibia", "Namibian|Windhoek"],
  ["ZA", "South Africa", "Southern", "southafrica", "South African|Johannesburg|Pretoria|Cape Town|Durban|Ramaphosa"],
  ["ZM", "Zambia", "Southern", "zambia", "Zambian|Lusaka"],
  ["ZW", "Zimbabwe", "Southern", "zimbabwe", "Zimbabwean|Harare|Bulawayo"],
];

export const REGIONS = ["North", "West", "Central", "East", "Southern"];
export const REGION_LABEL = {
  North: "North Africa", West: "West Africa", Central: "Central Africa",
  East: "East Africa", Southern: "Southern Africa",
};
export const COUNTRY = Object.fromEntries(COUNTRIES.map(([c, n, r, s]) => [c, { code: c, name: n, region: r, slug: s }]));
export const ALL_CODES = COUNTRIES.map((c) => c[0]);
export const PAN = { code: "AF", name: "Pan-African / continental" };

export function countryName(code) {
  return code === "AF" ? "Pan-African" : COUNTRY[code]?.name || code;
}
export function flag(code) {
  if (!code || code === "AF") return "🌍";
  return String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

export const BEATS = [
  ["politics", "Politics & elections", "election|elections|parliament|president|presidential|minister|party|vote|voters|senate|governor|opposition|cabinet|lawmakers|MPs?|campaign|junta|prime minister|PM"],
  ["governance", "Governance, courts & corruption", "court|judge|justice|corruption|graft|audit|anti-graft|tribunal|constitution|lawsuit|accountability|EFCC|ombudsman"],
  ["business", "Business & economy", "economy|economic|bank|banking|market|investment|investors|trade|inflation|cedi|naira|shilling|rand|GDP|IMF|World Bank|debt|budget|tax|revenue|stock|exchange|firm|company|business|prices|currency|bond|eurobond"],
  ["tech", "Technology & startups", "tech|technology|digital|startup|start-up|fintech|\\bAI\\b|artificial intelligence|internet|mobile money|telecom|cyber|data centre|data center|software|innovation"],
  ["health", "Health", "health|hospital|disease|malaria|cholera|vaccine|vaccination|ebola|mpox|HIV|AIDS|tuberculosis|doctors|nurses|medical|outbreak|maternal"],
  ["security", "Security & conflict", "attack|attacks|military|army|soldiers|police|terror|terrorist|militant|insurgent|jihadist|killed|kidnap|kidnapped|bandits|conflict|war|coup|rebels|ceasefire|troops|gunmen|violence"],
  ["energy", "Energy, oil & mining", "oil|gas|LNG|mining|mine|gold|power|electricity|energy|solar|lithium|cobalt|refinery|fuel|petroleum|dumsor|load-shedding|loadshedding"],
  ["agriculture", "Agriculture, climate & environment", "agriculture|agric|farm|farmers|cocoa|coffee|food|harvest|climate|flood|floods|drought|environment|forest|wildlife|galamsey|pollution|COP\\d+"],
  ["sport", "Sport", "football|AFCON|CAF\\b|FIFA|Black Stars|Super Eagles|Bafana|Harambee|athletics|match|league|cup|coach|striker|olympic|marathon|boxing|rugby|cricket|basketball"],
  ["entertainment", "Entertainment, arts & culture", "music|musician|film|movie|Afrobeats|Amapiano|Nollywood|Ghallywood|artist|festival|celebrity|fashion|culture|album|award|concert|actor|actress"],
  ["education", "Education", "school|schools|university|universities|students|education|exam|exams|teacher|teachers|WASSCE|WAEC|JAMB|scholarship"],
  ["society", "Society, rights & gender", "human rights|rights|women|gender|youth|protest|protesters|migrants|migration|refugees|children|disability|poverty|housing|LGBT"],
  ["diplomacy", "Diplomacy & regional affairs", "African Union|ECOWAS|peace talks|peace deal|leaders meet|SADC|\\bEAC\\b|AfCFTA|diplomat|diplomatic|summit|bilateral|United Nations|envoy|embassy|sanctions|AES\\b"],
  ["media", "Media & press freedom", "journalist|journalists|press freedom|media|broadcaster|broadcast|newspaper|censorship"],
  ["general", "General news", ""],
];
export const BEAT_LABEL = Object.fromEntries(BEATS.map(([k, l]) => [k, l]));

export const TYPES = [
  ["breaking", "Breaking news", "Major developments as they happen"],
  ["news", "News reports", "The day's headlines from across the continent"],
  ["analysis", "Analysis & opinion", "Editorials, columns and explainers"],
  ["release", "Press releases & statements", "Official releases from Xtensions clients and partners"],
  ["events", "Briefings & events", "Press conferences, launches and media briefings"],
  ["opportunities", "Interview & content opportunities", "Spokespeople, podcast and documentary opportunities"],
  ["data", "Reports & data", "New research, surveys and data releases"],
];
export const TYPE_LABEL = Object.fromEntries(TYPES.map(([k, l]) => [k, l]));

export const FREQUENCIES = [
  ["daily", "Daily digest", "Every morning (05:00 GMT)"],
  ["weekdays", "Weekday digest", "Monday to Friday mornings"],
  ["weekly", "Weekly round-up", "Monday mornings"],
  ["breaking", "Breaking alerts only", "No digest. Only major breaking stories"],
];

export const ROLES = ["Reporter", "Editor", "News editor / desk", "Producer", "Presenter / host", "Columnist", "Blogger", "Influencer / creator", "Podcaster", "Photojournalist", "Communications professional", "Other"];
export const MEDIUMS = ["Print", "Online", "TV", "Radio", "Wire / agency", "Podcast", "Social / creator", "Newsletter", "Multiple"];

// ---------- classification helpers ----------
const COUNTRY_TERMS = (() => {
  // Every name/term individually, longest first, so "Congo-Brazzaville" wins over "Congo" and "South Sudan" over "Sudan".
  const rows = [];
  for (const [code, name, , , extra] of COUNTRIES) {
    for (const t of [name, ...(extra ? extra.split("|") : [])]) {
      if (!t) continue;
      rows.push({ code, len: t.length, re: new RegExp(`(?<![A-Za-z])${t.replace(/[.*+?^${}()[\]\\]/g, "\\$&")}(?![A-Za-z])`, "gi") });
    }
  }
  return rows.sort((a, b) => b.len - a.len);
})();

export function detectCountries(text) {
  let t = ` ${text} `;
  const found = [];
  for (const p of COUNTRY_TERMS) {
    p.re.lastIndex = 0;
    if (p.re.test(t)) {
      if (!found.includes(p.code)) found.push(p.code);
      p.re.lastIndex = 0;
      t = t.replace(p.re, " ");
    }
  }
  return found;
}

const BEAT_RES = BEATS.filter((b) => b[2]).map(([k, , pat]) => [k, new RegExp(`(?<![A-Za-z])(${pat})(?![A-Za-z])`, "i")]);
export function detectBeats(text) {
  const out = BEAT_RES.filter(([, re]) => re.test(text)).map(([k]) => k);
  return out.length ? out.slice(0, 3) : ["general"];
}

const BREAKING_RE = /(?<![A-Za-z])(breaking|just in|kill(s|ed)?|dies|died|dead|death toll|coup|explosions?|blasts?|attack(s|ed)?|earthquake|resign(s|ed)?|resignation|arrest(s|ed)?|sack(s|ed)?|state of emergency|crash(es)?|abduct(s|ed)?|massacre|curfew|impeached)(?![A-Za-z])/i;
export function looksBreaking(title) {
  return BREAKING_RE.test(title);
}
const ANALYSIS_RE = /(\[(opinion|editorial|column|analysis|interview)\])|(^|\s)(opinion|editorial|analysis|explainer|column)\s*[:|-]|,\s+By\s+[A-Z]/i;
export function looksAnalysis(title) {
  return ANALYSIS_RE.test(title);
}

export function expandCountrySelection(values) {
  const v = new Set(values);
  if (v.has("ALL")) return ["ALL"];
  const out = new Set();
  for (const x of v) {
    if (x.startsWith("R:")) COUNTRIES.filter((c) => c[2] === x.slice(2)).forEach((c) => out.add(c[0]));
    else if (COUNTRY[x] || x === "AF") out.add(x);
  }
  return [...out];
}

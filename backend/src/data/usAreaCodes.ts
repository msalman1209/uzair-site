/**
 * Compact US NANP area-code geographic reference (area code -> main city,
 * state, ZIP sectional prefixes). This is REFERENCE data only, used to
 * enrich provider prefix options (city/state/ZIP search in the picker) and
 * to resolve state targeting to area codes. It never invents stock: stock
 * always comes from the provider, and unknown area codes stay
 * city/state null with empty zipPrefixes.
 *
 * Tuple: [areaCode, city, state, zipPrefixesCsv]
 */
type Row = [string, string, string, string];

const ROWS: Row[] = [
  // Alabama
  ["205", "Birmingham", "AL", "350,351,352"], ["251", "Mobile", "AL", "365,366"],
  ["256", "Huntsville", "AL", "356,357,358"], ["334", "Montgomery", "AL", "360,361"],
  ["938", "Huntsville", "AL", "356,357,358"],
  // Alaska / Arizona
  ["907", "Anchorage", "AK", "995,996,997"],
  ["480", "Mesa", "AZ", "852,853"], ["520", "Tucson", "AZ", "856,857"],
  ["602", "Phoenix", "AZ", "850,851"], ["623", "Glendale", "AZ", "853"],
  ["928", "Flagstaff", "AZ", "860,863,864"],
  // Arkansas
  ["479", "Fayetteville", "AR", "727,728"], ["501", "Little Rock", "AR", "720,721,722"],
  ["870", "Jonesboro", "AR", "724,725,716"],
  // California
  ["209", "Stockton", "CA", "952,953"], ["213", "Los Angeles", "CA", "900"],
  ["279", "Sacramento", "CA", "956,957,958"], ["310", "Santa Monica", "CA", "902,904"],
  ["323", "Los Angeles", "CA", "900,902"], ["341", "Oakland", "CA", "946,947"],
  ["408", "San Jose", "CA", "950,951"], ["415", "San Francisco", "CA", "941"],
  ["424", "Santa Monica", "CA", "902,904"], ["442", "Palm Springs", "CA", "922,760"],
  ["510", "Oakland", "CA", "945,946,947"], ["530", "Redding", "CA", "956,959,960"],
  ["559", "Fresno", "CA", "936,937,938"], ["562", "Long Beach", "CA", "906,907,908"],
  ["619", "San Diego", "CA", "919,921"], ["626", "Pasadena", "CA", "910,911,917"],
  ["628", "San Francisco", "CA", "941"], ["650", "San Mateo", "CA", "940,944"],
  ["657", "Anaheim", "CA", "926,927,928"], ["661", "Bakersfield", "CA", "932,933,935"],
  ["669", "San Jose", "CA", "950,951"], ["707", "Santa Rosa", "CA", "945,954,955"],
  ["714", "Anaheim", "CA", "926,927,928"], ["747", "Burbank", "CA", "913,915"],
  ["760", "Escondido", "CA", "920,922,935"], ["805", "Santa Barbara", "CA", "930,931,934"],
  ["818", "Burbank", "CA", "913,915,916"], ["820", "Santa Barbara", "CA", "930,931"],
  ["831", "Salinas", "CA", "939,950"], ["840", "San Diego", "CA", "919,921"],
  ["858", "La Jolla", "CA", "920,921"], ["909", "San Bernardino", "CA", "917,923,924"],
  ["916", "Sacramento", "CA", "956,957,958"], ["925", "Walnut Creek", "CA", "945"],
  ["949", "Irvine", "CA", "926,927"], ["951", "Riverside", "CA", "917,925,928"],
  // Colorado
  ["303", "Denver", "CO", "800,801,802"], ["719", "Colorado Springs", "CO", "808,809,810"],
  ["720", "Denver", "CO", "800,801,802"], ["970", "Fort Collins", "CO", "805,806,814,816"],
  // Connecticut / Delaware / DC
  ["203", "Bridgeport", "CT", "066,068,069"], ["475", "Bridgeport", "CT", "066,068,069"],
  ["860", "Hartford", "CT", "060,061,062,063"], ["959", "Hartford", "CT", "060,061"],
  ["302", "Wilmington", "DE", "197,198,199"], ["202", "Washington", "DC", "200,202,203,204,205"],
  // Florida
  ["239", "Fort Myers", "FL", "339,341"], ["305", "Miami", "FL", "330,331,332"],
  ["321", "Orlando", "FL", "327,328,329"], ["352", "Gainesville", "FL", "326,344"],
  ["386", "Daytona Beach", "FL", "320,321"], ["407", "Orlando", "FL", "327,328"],
  ["561", "West Palm Beach", "FL", "334"], ["727", "St. Petersburg", "FL", "337,346"],
  ["754", "Fort Lauderdale", "FL", "330,333"], ["772", "Port St. Lucie", "FL", "349"],
  ["786", "Miami", "FL", "330,331,332"], ["813", "Tampa", "FL", "335,336"],
  ["850", "Tallahassee", "FL", "323,324,325"], ["863", "Lakeland", "FL", "338"],
  ["904", "Jacksonville", "FL", "320,322"], ["941", "Sarasota", "FL", "339,342"],
  ["954", "Fort Lauderdale", "FL", "330,333"],
  // Georgia
  ["229", "Albany", "GA", "317,398"], ["404", "Atlanta", "GA", "300,303"],
  ["470", "Atlanta", "GA", "300,303"], ["478", "Macon", "GA", "310,312"],
  ["678", "Atlanta", "GA", "300,301,302,303"], ["706", "Augusta", "GA", "306,308,309"],
  ["762", "Augusta", "GA", "306,308,309"], ["770", "Atlanta", "GA", "300,301,302"],
  ["912", "Savannah", "GA", "313,314"],
  // Hawaii / Idaho
  ["808", "Honolulu", "HI", "967,968"], ["208", "Boise", "ID", "832,833,834,836,837"],
  ["986", "Boise", "ID", "832,833,834,836,837"],
  // Illinois
  ["217", "Springfield", "IL", "618,619,620,625,626,627"], ["224", "Waukegan", "IL", "600,601,602"],
  ["309", "Peoria", "IL", "612,614,615,616"], ["312", "Chicago", "IL", "606"],
  ["331", "Aurora", "IL", "601,605"], ["618", "East St. Louis", "IL", "620,622,628,629"],
  ["630", "Aurora", "IL", "601,605"], ["708", "Cicero", "IL", "604,608"],
  ["773", "Chicago", "IL", "606,607"], ["779", "Rockford", "IL", "610,611"],
  ["815", "Rockford", "IL", "604,610,611,613"], ["847", "Waukegan", "IL", "600,601,602"],
  ["872", "Chicago", "IL", "606,607"],
  // Indiana
  ["219", "Gary", "IN", "463,464"], ["260", "Fort Wayne", "IN", "467,468"],
  ["317", "Indianapolis", "IN", "460,461,462"], ["463", "Indianapolis", "IN", "460,461,462"],
  ["574", "South Bend", "IN", "465,466,469"], ["765", "Lafayette", "IN", "469,473,479"],
  ["812", "Evansville", "IN", "470,471,472,474,475,476,477,478"],
  ["930", "Evansville", "IN", "470,471,472,474,475,476,477,478"],
  // Iowa / Kansas
  ["319", "Cedar Rapids", "IA", "522,523,524,526,527,528"], ["515", "Des Moines", "IA", "500,501,502,503"],
  ["563", "Davenport", "IA", "520,521,527,528"], ["641", "Mason City", "IA", "504,505,506,508"],
  ["712", "Sioux City", "IA", "510,511,512,515,516"],
  ["316", "Wichita", "KS", "670,671,672"], ["620", "Dodge City", "KS", "670,675,676,678,679"],
  ["785", "Topeka", "KS", "660,664,665,666,667,674"], ["913", "Kansas City", "KS", "660,661,662"],
  // Kentucky / Louisiana
  ["270", "Bowling Green", "KY", "420,421,422,423,424,427"], ["364", "Bowling Green", "KY", "420,421,422"],
  ["502", "Louisville", "KY", "400,401,402"], ["606", "Ashland", "KY", "403,404,405,407,408,409,411,412,413,414,415,416,417,418"],
  ["859", "Lexington", "KY", "403,404,405,406,410"],
  ["225", "Baton Rouge", "LA", "707,708"], ["318", "Shreveport", "LA", "710,711,712,713,714"],
  ["337", "Lafayette", "LA", "705,706"], ["504", "New Orleans", "LA", "700,701"],
  ["985", "Houma", "LA", "703,704"],
  // Maine / Maryland / Massachusetts
  ["207", "Portland", "ME", "039,040,041,042,043,044,045,046,047,048,049"],
  ["240", "Silver Spring", "MD", "206,207,208,209"], ["301", "Silver Spring", "MD", "206,207,208,209,217"],
  ["410", "Baltimore", "MD", "210,211,212,214,216,218,219"], ["443", "Baltimore", "MD", "210,211,212,214,216,218,219"],
  ["667", "Baltimore", "MD", "210,211,212"],
  ["339", "Waltham", "MA", "017,018,019,021,022,024"], ["351", "Lowell", "MA", "018,019"],
  ["413", "Springfield", "MA", "010,011"], ["508", "Worcester", "MA", "015,016,017,020,023,025,026,027"],
  ["617", "Boston", "MA", "021,022,024"], ["774", "Worcester", "MA", "015,016,017,020,023,025,026,027"],
  ["781", "Waltham", "MA", "017,018,019,021,022,024"], ["857", "Boston", "MA", "021,022,024"],
  ["978", "Lowell", "MA", "018,019"],
  // Michigan
  ["231", "Traverse City", "MI", "493,494,496,497,498"], ["248", "Troy", "MI", "480,483"],
  ["269", "Kalamazoo", "MI", "490,491"], ["313", "Detroit", "MI", "482"],
  ["517", "Lansing", "MI", "488,489"], ["586", "Warren", "MI", "480"],
  ["616", "Grand Rapids", "MI", "493,494,495"], ["734", "Ann Arbor", "MI", "481"],
  ["810", "Flint", "MI", "484,485"], ["906", "Marquette", "MI", "498,499"],
  ["947", "Troy", "MI", "480,483"], ["989", "Saginaw", "MI", "486,487"],
  // Minnesota / Mississippi / Missouri
  ["218", "Duluth", "MN", "556,557,558,559,564,565,566,567"], ["320", "St. Cloud", "MN", "553,562,563,564"],
  ["507", "Rochester", "MN", "559,560,561"], ["612", "Minneapolis", "MN", "554"],
  ["651", "St. Paul", "MN", "550,551"], ["763", "Brooklyn Park", "MN", "553,554"],
  ["952", "Bloomington", "MN", "553,554"],
  ["228", "Biloxi", "MS", "395"], ["601", "Jackson", "MS", "390,391,392,393,394,396"],
  ["662", "Tupelo", "MS", "386,387,388,389"], ["769", "Jackson", "MS", "390,391,392,393,394,396"],
  ["314", "St. Louis", "MO", "630,631"], ["417", "Springfield", "MO", "656,657,658"],
  ["573", "Columbia", "MO", "633,634,636,637,638,639,650,651,652,653"],
  ["636", "St. Charles", "MO", "630,633"], ["660", "Sedalia", "MO", "644,645,646,647,648,649,653"],
  ["816", "Kansas City", "MO", "640,641"],
  // Montana / Nebraska / Nevada / New Hampshire
  ["406", "Billings", "MT", "590,591,592,593,594,595,596,597,598,599"],
  ["308", "Grand Island", "NE", "688,689,690,691,692,693"], ["402", "Omaha", "NE", "680,681,683,684,685,686,687"],
  ["531", "Omaha", "NE", "680,681,683,684,685,686,687"],
  ["702", "Las Vegas", "NV", "889,890,891"], ["725", "Las Vegas", "NV", "889,890,891"],
  ["775", "Reno", "NV", "893,894,895,897,898"],
  ["603", "Manchester", "NH", "030,031,032,033,034,035,036,037,038"],
  // New Jersey
  ["201", "Jersey City", "NJ", "070,071,072,073,074,075,076,078,079"],
  ["551", "Jersey City", "NJ", "070,071,072,073,074,075,076,078,079"],
  ["609", "Trenton", "NJ", "080,081,082,083,084,085,086,087,088,089"],
  ["732", "New Brunswick", "NJ", "077,088,089"], ["848", "New Brunswick", "NJ", "077,088,089"],
  ["856", "Camden", "NJ", "080,081,083"], ["862", "Newark", "NJ", "070,071,072,073,074,075,076,078,079"],
  ["908", "Elizabeth", "NJ", "070,072,078,079,088"], ["973", "Newark", "NJ", "070,071,072,073,074,075,076,078,079"],
  // New Mexico / New York
  ["505", "Albuquerque", "NM", "870,871,872,873,874,875,877,878,879,880,881,882,883,884,885"],
  ["575", "Las Cruces", "NM", "880,881,882,883,884,885"],
  ["212", "New York", "NY", "100,101,102"], ["315", "Syracuse", "NY", "130,131,132,133,134,135,136,137,138,139"],
  ["332", "New York", "NY", "100,101,102"], ["347", "Brooklyn", "NY", "103,104,112,113,114,116"],
  ["516", "Hempstead", "NY", "110,115"], ["518", "Albany", "NY", "120,121,122,123,128,129"],
  ["585", "Rochester", "NY", "140,144,145,146"], ["607", "Binghamton", "NY", "137,138,139,148,149"],
  ["631", "Hauppauge", "NY", "117,118,119"], ["646", "New York", "NY", "100,101,102"],
  ["680", "Syracuse", "NY", "130,131,132,133,134,135,136,137,138,139"],
  ["716", "Buffalo", "NY", "140,141,142,143,147"], ["718", "Brooklyn", "NY", "103,104,112,113,114,116"],
  ["845", "Poughkeepsie", "NY", "105,106,107,108,109,124,125,126,127"],
  ["914", "White Plains", "NY", "105,106,107,108"], ["917", "New York", "NY", "100,101,102,103,104,112,113,114,116"],
  ["929", "Brooklyn", "NY", "103,104,112,113,114,116"],
  // North Carolina / North Dakota
  ["252", "Greenville", "NC", "278,279"], ["336", "Greensboro", "NC", "270,271,272,273,274"],
  ["704", "Charlotte", "NC", "280,281,282"], ["743", "Greensboro", "NC", "270,271,272,273,274"],
  ["828", "Asheville", "NC", "286,287,288,289"], ["910", "Wilmington", "NC", "283,284"],
  ["919", "Raleigh", "NC", "275,276,277"], ["980", "Charlotte", "NC", "280,281,282"],
  ["984", "Raleigh", "NC", "275,276,277"],
  ["701", "Fargo", "ND", "580,581,582,583,584,585,586,587,588"],
  // Ohio / Oklahoma
  ["216", "Cleveland", "OH", "440,441"], ["220", "Columbus", "OH", "430,431,432"],
  ["234", "Akron", "OH", "442,443,444,445,446,447"], ["283", "Cincinnati", "OH", "450,451,452"],
  ["330", "Akron", "OH", "442,443,444,445,446,447"], ["380", "Columbus", "OH", "430,431,432"],
  ["419", "Toledo", "OH", "434,435,436,448,458,567"], ["440", "Cleveland", "OH", "440,441"],
  ["513", "Cincinnati", "OH", "450,451,452"], ["567", "Toledo", "OH", "434,435,436,448,458"],
  ["614", "Columbus", "OH", "430,431,432"], ["740", "Zanesville", "OH", "430,431,433,437,438,439,456,457"],
  ["937", "Dayton", "OH", "453,454,455,458"],
  ["405", "Oklahoma City", "OK", "730,731"], ["539", "Tulsa", "OK", "740,741"],
  ["580", "Lawton", "OK", "734,735,736,737,738,739"], ["918", "Tulsa", "OK", "740,741,743,744,745,746,747,749"],
  // Oregon / Pennsylvania
  ["458", "Eugene", "OR", "970,971,972,973,974,975,976,977,978,979"],
  ["503", "Portland", "OR", "970,971,972"], ["541", "Eugene", "OR", "973,974,975,976,977,978,979"],
  ["971", "Portland", "OR", "970,971,972"],
  ["215", "Philadelphia", "PA", "190,191"], ["267", "Philadelphia", "PA", "190,191"],
  ["272", "Scranton", "PA", "177,178,179,180,181,182,183,184,185,186,187,188"],
  ["412", "Pittsburgh", "PA", "150,151,152"], ["445", "Philadelphia", "PA", "190,191"],
  ["484", "Allentown", "PA", "180,181,182,183,184,185,186,187,188,189,193,194,195,196"],
  ["570", "Scranton", "PA", "177,178,179,180,181,182,183,184,185,186,187,188"],
  ["610", "Allentown", "PA", "180,181,182,183,184,185,186,187,188,189,193,194,195,196"],
  ["717", "Harrisburg", "PA", "170,171,172,173,174,175,176,177,178,179"],
  ["724", "New Castle", "PA", "150,151,152,153,154,155,156,157,158,159,160,161,162,163,164,165,166,167,168"],
  ["814", "Erie", "PA", "159,160,161,162,163,164,165,166,167,168,169"],
  ["878", "Pittsburgh", "PA", "150,151,152"],
  // Rhode Island / South Carolina / South Dakota
  ["401", "Providence", "RI", "028,029"],
  ["803", "Columbia", "SC", "290,291,292,293,294,295,296,297,298,299"],
  ["843", "Charleston", "SC", "294,295"], ["854", "Charleston", "SC", "294,295"],
  ["864", "Greenville", "SC", "293,296,297"],
  ["605", "Sioux Falls", "SD", "570,571,572,573,574,575,576,577"],
  // Tennessee / Texas
  ["423", "Chattanooga", "TN", "373,374,376,377,378,379,380,381,382,383,384,385"],
  ["615", "Nashville", "TN", "370,371,372"], ["629", "Nashville", "TN", "370,371,372"],
  ["731", "Jackson", "TN", "380,381,382,383"], ["865", "Knoxville", "TN", "377,378,379"],
  ["901", "Memphis", "TN", "380,381"], ["931", "Clarksville", "TN", "370,371,372,373,374,384,385"],
  ["210", "San Antonio", "TX", "780,781,782"], ["214", "Dallas", "TX", "750,751,752,753"],
  ["254", "Waco", "TX", "764,765,766,767"], ["281", "Houston", "TX", "770,772,773,774,775"],
  ["325", "Abilene", "TX", "768,769,795,796"], ["346", "Houston", "TX", "770,772,773,774,775"],
  ["361", "Corpus Christi", "TX", "779,783,784"], ["409", "Beaumont", "TX", "759,776,777,778"],
  ["430", "Tyler", "TX", "754,755,756,757,758"], ["432", "Midland", "TX", "797,798,799"],
  ["469", "Dallas", "TX", "750,751,752,753"], ["512", "Austin", "TX", "733,786,787"],
  ["682", "Fort Worth", "TX", "760,761"], ["713", "Houston", "TX", "770,771,772,773,774,775"],
  ["726", "San Antonio", "TX", "780,781,782"], ["737", "Austin", "TX", "733,786,787"],
  ["806", "Lubbock", "TX", "790,791,792,793,794"], ["817", "Fort Worth", "TX", "760,761"],
  ["830", "New Braunfels", "TX", "780,781,782,788,789"], ["832", "Houston", "TX", "770,772,773,774,775"],
  ["903", "Tyler", "TX", "754,755,756,757,758"], ["915", "El Paso", "TX", "798,799"],
  ["936", "Conroe", "TX", "759,773,778"], ["940", "Denton", "TX", "750,751,752,753,762,763,764"],
  ["956", "Laredo", "TX", "780,785,786"], ["972", "Dallas", "TX", "750,751,752,753"],
  ["979", "Bryan", "TX", "774,778,779"],
  // Utah / Vermont / Virginia
  ["385", "Salt Lake City", "UT", "840,841"], ["435", "St. George", "UT", "840,843,844,845,846,847"],
  ["801", "Salt Lake City", "UT", "840,841"],
  ["802", "Burlington", "VT", "050,051,052,053,054,056,057,058,059"],
  ["276", "Bristol", "VA", "240,241,242,243,244,245,246"], ["434", "Charlottesville", "VA", "229,239,244,245,246"],
  ["540", "Roanoke", "VA", "201,220,221,222,223,224,225,226,227,228,229,240,241"],
  ["571", "Arlington", "VA", "201,220,221,222,223"], ["703", "Arlington", "VA", "201,220,221,222,223"],
  ["757", "Norfolk", "VA", "233,234,235,236,237,238"], ["804", "Richmond", "VA", "224,225,230,231,232,238"],
  // Washington / West Virginia / Wisconsin / Wyoming
  ["206", "Seattle", "WA", "980,981"], ["253", "Tacoma", "WA", "983,984"],
  ["360", "Olympia", "WA", "983,985,986"], ["425", "Everett", "WA", "980,982"],
  ["509", "Spokane", "WA", "988,989,990,991,992,993,994"], ["564", "Olympia", "WA", "983,985,986"],
  ["304", "Charleston", "WV", "247,248,249,250,251,252,253,254,255,256,257,258,259,260,261,262,263,264,265,266,267,268"],
  ["681", "Charleston", "WV", "247,248,249,250,251,252,253,254,255,256,257,258,259,260,261,262,263,264,265,266,267,268"],
  ["262", "Racine", "WI", "530,531,534"], ["414", "Milwaukee", "WI", "530,531,532"],
  ["534", "Eau Claire", "WI", "540,541,542,543,544,545,546,547,548"],
  ["608", "Madison", "WI", "535,537,538,539"], ["715", "Eau Claire", "WI", "540,541,542,543,544,545,546,547,548"],
  ["920", "Green Bay", "WI", "530,541,542,543,544,549"],
  ["307", "Cheyenne", "WY", "820,821,822,823,824,825,826,827,828,829,830,831"],
];

export interface AreaCodeInfo {
  areaCode: string;
  city: string;
  state: string;
  zipPrefixes: string[];
}

export const US_AREA_CODES: AreaCodeInfo[] = ROWS.map(([areaCode, city, state, zips]) => ({
  areaCode,
  city,
  state,
  zipPrefixes: zips ? zips.split(",") : [],
}));

const BY_CODE = new Map(US_AREA_CODES.map((r) => [r.areaCode, r]));

export const US_STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/** Reference info for one 3-digit area code, or null when unknown. */
export function areaCodeInfo(areaCode: string | null | undefined): AreaCodeInfo | null {
  if (!areaCode) return null;
  return BY_CODE.get(areaCode) ?? null;
}

/** Normalize a state name/abbreviation to its USPS code, or null. */
export function normalizeState(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return null;
  const raw = input.trim();
  const upper = raw.toUpperCase();
  if (US_STATE_NAMES[upper]) return upper;
  const lower = raw.toLowerCase();
  for (const [code, name] of Object.entries(US_STATE_NAMES)) {
    if (name.toLowerCase() === lower) return code;
  }
  return null;
}

/** All reference area codes for a state (empty when the state is unknown). */
export function areaCodesForState(state: string): string[] {
  const code = normalizeState(state);
  if (!code) return [];
  return US_AREA_CODES.filter((r) => r.state === code).map((r) => r.areaCode);
}

/**
 * Derive the 3-digit NANP area code from a provider prefix or phone number:
 * "1262" -> "262", "262" -> "262", "+1 (262) 555-0100" -> "262".
 * Returns null when no plausible area code is present.
 */
export function deriveAreaCode(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const digits = String(value).replace(/\D/g, "");
  if (digits.length === 3) return digits;
  if (digits.length === 4 && digits.startsWith("1")) return digits.slice(1);
  if (digits.length === 10) return digits.slice(0, 3);
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1, 4);
  if (digits.length > 4 && digits.length < 10) {
    // Longer provider prefix, e.g. "1262555": area code follows the 1.
    return digits.startsWith("1") ? digits.slice(1, 4) : digits.slice(0, 3);
  }
  return null;
}

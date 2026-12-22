/** Cities and their airports (IATA codes). The first code is the main one. Not a full list: an unknown city makes the agent ask. */
export interface Place { name: string; codes: string[]; also?: string[] }
const P = (name: string, codes: string, also = ""): Place => ({ name, codes: codes.split(" "), also: also ? also.split("|") : [] });
export const PLACES: Place[] = [
  P("Delhi", "DEL DXN HDO", "new delhi|noida|gurgaon|gurugram"), P("Mumbai", "BOM NMI", "bombay|navi mumbai"), P("Bengaluru", "BLR", "bangalore|bengaluru"), P("Chennai", "MAA", "madras"), P("Kolkata", "CCU", "calcutta"),
  P("Hyderabad", "HYD"), P("Ahmedabad", "AMD"), P("Pune", "PNQ", "poona"), P("Goa", "GOI GOX", "panaji|panjim"), P("Kochi", "COK", "cochin"), P("Jaipur", "JAI"), P("Lucknow", "LKO"), P("Guwahati", "GAU", "gauhati"),
  P("Srinagar", "SXR"), P("Jammu", "IXJ"), P("Leh", "IXL", "ladakh"), P("Amritsar", "ATQ"), P("Chandigarh", "IXC"), P("Dehradun", "DED"), P("Patna", "PAT"), P("Ranchi", "IXR"), P("Bhubaneswar", "BBI"), P("Raipur", "RPR"),
  P("Nagpur", "NAG"), P("Indore", "IDR"), P("Bhopal", "BHO"), P("Varanasi", "VNS", "banaras|benares"), P("Prayagraj", "IXD", "allahabad"), P("Ayodhya", "AYJ"), P("Gorakhpur", "GOP"), P("Udaipur", "UDR"), P("Jodhpur", "JDH"), P("Jaisalmer", "JSA"),
  P("Surat", "STV"), P("Vadodara", "BDQ", "baroda"), P("Rajkot", "HSR"), P("Coimbatore", "CJB"), P("Madurai", "IXM"), P("Tiruchirappalli", "TRZ", "trichy"), P("Thiruvananthapuram", "TRV", "trivandrum"), P("Kozhikode", "CCJ", "calicut"), P("Kannur", "CNN"),
  P("Mangaluru", "IXE", "mangalore"), P("Hubballi", "HBX", "hubli"), P("Belagavi", "IXG", "belgaum"), P("Visakhapatnam", "VTZ", "vizag|vishakhapatnam"), P("Vijayawada", "VGA"), P("Tirupati", "TIR"), P("Rajahmundry", "RJA"), P("Aurangabad", "IXU"), P("Nashik", "ISK"), P("Shirdi", "SAG"),
  P("Bagdogra", "IXB", "siliguri|darjeeling"), P("Agartala", "IXA"), P("Imphal", "IMF"), P("Dibrugarh", "DIB"), P("Silchar", "IXS"), P("Aizawl", "AJL"), P("Dimapur", "DMU"), P("Port Blair", "IXZ", "andaman"), P("Jabalpur", "JLR"), P("Gwalior", "GWL"), P("Darbhanga", "DBR"), P("Gaya", "GAY"),
  P("Dubai", "DXB"), P("Abu Dhabi", "AUH"), P("Sharjah", "SHJ"), P("Doha", "DOH"), P("Muscat", "MCT"), P("Riyadh", "RUH"), P("Jeddah", "JED"), P("Kuwait", "KWI"), P("Bahrain", "BAH"), P("Kathmandu", "KTM"), P("Colombo", "CMB"), P("Dhaka", "DAC"), P("Male", "MLE", "maldives"),
  P("Singapore", "SIN"), P("Bangkok", "BKK DMK"), P("Phuket", "HKT"), P("Kuala Lumpur", "KUL"), P("Bali", "DPS", "denpasar"), P("Jakarta", "CGK"), P("Hong Kong", "HKG"), P("Tokyo", "NRT HND"), P("Seoul", "ICN"), P("Ho Chi Minh City", "SGN", "saigon"), P("Hanoi", "HAN"),
  P("Paris", "CDG"), P("Frankfurt", "FRA"), P("Amsterdam", "AMS"), P("Rome", "FCO"), P("Zurich", "ZRH"), P("Istanbul", "IST"), P("Toronto", "YYZ"), P("Vancouver", "YVR"), P("Sydney", "SYD"), P("Melbourne", "MEL"), P("Nairobi", "NBO"),
  // United States
  P("New York", "JFK EWR LGA", "nyc|manhattan"), P("Los Angeles", "LAX"), P("San Francisco", "SFO"), P("San Jose", "SJC"), P("San Diego", "SAN"), P("Oakland", "OAK"), P("Sacramento", "SMF"), P("Seattle", "SEA"), P("Portland", "PDX"), P("Las Vegas", "LAS", "vegas"), P("Phoenix", "PHX"), P("Denver", "DEN"), P("Salt Lake City", "SLC"), P("Dallas", "DFW DAL", "fort worth"), P("Houston", "IAH HOU"), P("Austin", "AUS"), P("San Antonio", "SAT"), P("Chicago", "ORD MDW"), P("Minneapolis", "MSP"), P("Detroit", "DTW"), P("Cleveland", "CLE"), P("Columbus", "CMH"), P("Pittsburgh", "PIT"), P("Philadelphia", "PHL"), P("Boston", "BOS"), P("Washington", "IAD DCA BWI", "washington dc|baltimore"), P("Atlanta", "ATL"), P("Charlotte", "CLT"), P("Raleigh", "RDU"), P("Nashville", "BNA"), P("Memphis", "MEM"), P("New Orleans", "MSY"), P("Miami", "MIA"), P("Fort Lauderdale", "FLL"), P("Orlando", "MCO"), P("Tampa", "TPA"), P("Kansas City", "MCI"), P("St Louis", "STL", "st. louis|saint louis"), P("Indianapolis", "IND"), P("Milwaukee", "MKE"), P("Honolulu", "HNL", "hawaii"), P("Anchorage", "ANC"),
  // United Kingdom, and where people fly from there
  P("London", "LHR LGW STN LTN LCY", "heathrow"), P("Manchester", "MAN"), P("Birmingham", "BHX"), P("Edinburgh", "EDI"), P("Glasgow", "GLA"), P("Bristol", "BRS"), P("Liverpool", "LPL"), P("Newcastle", "NCL"), P("Leeds", "LBA", "bradford"), P("Belfast", "BFS BHD"), P("Aberdeen", "ABZ"), P("Cardiff", "CWL"), P("Southampton", "SOU"), P("Inverness", "INV"), P("Dublin", "DUB"), P("Barcelona", "BCN"), P("Madrid", "MAD"), P("Lisbon", "LIS"), P("Malaga", "AGP"), P("Alicante", "ALC"), P("Tenerife", "TFS"), P("Athens", "ATH"), P("Milan", "MXP LIN"), P("Venice", "VCE"), P("Vienna", "VIE"), P("Prague", "PRG"), P("Berlin", "BER"), P("Munich", "MUC"), P("Brussels", "BRU"), P("Copenhagen", "CPH"), P("Stockholm", "ARN"), P("Oslo", "OSL"), P("Geneva", "GVA"), P("Cairo", "CAI"), P("Cape Town", "CPT"), P("Johannesburg", "JNB"), P("Mauritius", "MRU"), P("Auckland", "AKL"),
];
const BY_CODE = new Map(PLACES.flatMap((p) => p.codes.map((c) => [c, p] as const)));
export const placeOfCode = (code: string): Place | undefined => BY_CODE.get(code);
export const cityName = (code: string): string => BY_CODE.get(code)?.name ?? code;
export interface PlaceHit { code: string; start: number; end: number }
/** Every place named in the text. A bare code counts only in capitals ("DEL"), so that words such as "male" and "gay" stay words. */
export function findPlaces(raw: string): PlaceHit[] {
  const hits: PlaceHit[] = [];
  const low = raw.toLowerCase();
  const names = PLACES.flatMap((p) => [p.name.toLowerCase(), ...(p.also ?? [])].map((n) => [n, p.codes[0]] as const)).sort((a, b) => b[0].length - a[0].length);
  const free = (s: number, e: number) => hits.every((h) => e <= h.start || s >= h.end);
  for (const [n, code] of names) for (const m of low.matchAll(new RegExp(`\\b${n}\\b`, "g"))) if (free(m.index, m.index + n.length)) hits.push({ code, start: m.index, end: m.index + n.length });
  for (const m of raw.matchAll(/\b[A-Z]{3}\b/g)) if (BY_CODE.has(m[0]) && free(m.index, m.index + 3)) hits.push({ code: m[0], start: m.index, end: m.index + 3 });
  return hits.sort((a, b) => a.start - b.start);
}

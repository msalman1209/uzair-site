export type ServerId = "real-sim" | "api" | "area-code" | "global";

export interface Server { id: ServerId; name: string; tag: string; desc: string; priceMult: number; validity: string; badge: string; refundable: boolean; features: string[]; }
export const SERVERS: Server[] = [
  { id:"real-sim", name:"Real Sim", tag:"Non-VoIP · Real SIM cards", desc:"Real physical SIM numbers. Non-VoIP, so they pass the checks that block virtual numbers at banks and other strict apps.", priceMult:2.4, validity:"2 to 30 days", badge:"Non-VoIP", refundable:false, features:["Works where virtual numbers fail","Pick the US area code you want","2 to 30 day options"] },
  { id:"api", name:"API Server", tag:"Premium · API link included", desc:"Our premium server for popular apps and stricter platforms. Long-validity numbers with an API link on every single one.", priceMult:1.8, validity:"Up to 90 days", badge:"Premium", refundable:false, features:["Active up to 90 days, no extra cost","Non-VoIP options","Shareable API link on every number"] },
  { id:"area-code", name:"Area Code", tag:"Pick your US state & area code", desc:"Pick the exact US state and area code you want, on two different carriers, and get the same number again whenever you need it.", priceMult:1.4, validity:"Single use / rental", badge:"Your area code", refundable:true, features:["Choose state + area code","Same number again later","Two carriers to choose from"] },
  { id:"global", name:"Global OTP", tag:"Biggest catalog · Lowest prices", desc:"Our widest catalog: over a thousand services and hundreds of countries, with the lowest one-time prices on the site.", priceMult:1.0, validity:"One-time, 20 min", badge:"Biggest catalog", refundable:true, features:["1,000+ services","200+ countries","One-time numbers from $0.10"] },
];
export const serverById = (id: string) => SERVERS.find(s=>s.id===id) || SERVERS[3];

export interface Service { name: string; category: string; base: number; popular?: boolean; }
export const SERVICES: Service[] = [
  {name:"WhatsApp",category:"Messaging",base:0.25,popular:true},{name:"Telegram",category:"Messaging",base:0.10,popular:true},
  {name:"Signal",category:"Messaging",base:0.20},{name:"Viber",category:"Messaging",base:0.18},{name:"WeChat",category:"Messaging",base:0.22},
  {name:"Discord",category:"Messaging",base:0.15},{name:"Snapchat",category:"Social",base:0.20,popular:true},
  {name:"TikTok",category:"Social",base:0.25,popular:true},{name:"Instagram",category:"Social",base:0.22,popular:true},
  {name:"Facebook",category:"Social",base:0.20,popular:true},{name:"X (Twitter)",category:"Social",base:0.30},
  {name:"LinkedIn",category:"Social",base:0.35},{name:"Reddit",category:"Social",base:0.18},{name:"Pinterest",category:"Social",base:0.20},
  {name:"YouTube",category:"Social",base:0.25},{name:"Twitch",category:"Social",base:0.20},
  {name:"Google",category:"Accounts",base:0.15,popular:true},{name:"Apple",category:"Accounts",base:0.30,popular:true},
  {name:"Microsoft",category:"Accounts",base:0.18,popular:true},{name:"Yahoo",category:"Accounts",base:0.15},
  {name:"Amazon",category:"Shopping",base:0.25},{name:"eBay",category:"Shopping",base:0.22},{name:"AliExpress",category:"Shopping",base:0.15},
  {name:"Shopee",category:"Shopping",base:0.15},{name:"Temu",category:"Shopping",base:0.18},
  {name:"Chime",category:"Finance",base:0.45,popular:true},{name:"MoneyLion",category:"Finance",base:0.60,popular:true},
  {name:"Varo",category:"Finance",base:0.60,popular:true},{name:"PayPal",category:"Finance",base:0.35,popular:true},
  {name:"Venmo",category:"Finance",base:0.30},{name:"Cash App",category:"Finance",base:0.30},{name:"Wise",category:"Finance",base:0.28},
  {name:"Revolut",category:"Finance",base:0.35},{name:"Binance",category:"Finance",base:0.25},{name:"Coinbase",category:"Finance",base:0.25},
  {name:"Uber",category:"Apps",base:0.20},{name:"Lyft",category:"Apps",base:0.20},{name:"Airbnb",category:"Apps",base:0.30},
  {name:"DoorDash",category:"Apps",base:0.20},{name:"Netflix",category:"Apps",base:0.25},{name:"Spotify",category:"Apps",base:0.20},
  {name:"OpenAI",category:"Accounts",base:0.35,popular:true},{name:"Claude",category:"Accounts",base:0.30},
  {name:"Zoom",category:"Apps",base:0.20},{name:"Slack",category:"Apps",base:0.20},{name:"Notion",category:"Apps",base:0.18},
  {name:"Tinder",category:"Dating",base:0.30},{name:"Bumble",category:"Dating",base:0.30},{name:"Hinge",category:"Dating",base:0.28},
  {name:"Steam",category:"Gaming",base:0.20},{name:"Epic Games",category:"Gaming",base:0.20},{name:"Roblox",category:"Gaming",base:0.18},
];
export const CATEGORIES = ["All","Messaging","Social","Accounts","Finance","Shopping","Apps","Dating","Gaming"];

export interface Country { code: string; name: string; dial: string; flag: string; mult: number; }
export const COUNTRIES: Country[] = [
  {code:"US",name:"United States",dial:"+1",flag:"🇺🇸",mult:1.0},{code:"GB",name:"United Kingdom",dial:"+44",flag:"🇬🇧",mult:1.2},
  {code:"CA",name:"Canada",dial:"+1",flag:"🇨🇦",mult:1.1},{code:"IN",name:"India",dial:"+91",flag:"🇮🇳",mult:0.7},
  {code:"PK",name:"Pakistan",dial:"+92",flag:"🇵🇰",mult:0.7},{code:"DE",name:"Germany",dial:"+49",flag:"🇩🇪",mult:1.2},
  {code:"FR",name:"France",dial:"+33",flag:"🇫🇷",mult:1.2},{code:"NL",name:"Netherlands",dial:"+31",flag:"🇳🇱",mult:1.1},
  {code:"BR",name:"Brazil",dial:"+55",flag:"🇧🇷",mult:0.9},{code:"NG",name:"Nigeria",dial:"+234",flag:"🇳🇬",mult:0.8},
  {code:"ID",name:"Indonesia",dial:"+62",flag:"🇮🇩",mult:0.8},{code:"PH",name:"Philippines",dial:"+63",flag:"🇵🇭",mult:0.8},
  {code:"AU",name:"Australia",dial:"+61",flag:"🇦🇺",mult:1.2},{code:"TR",name:"Turkey",dial:"+90",flag:"🇹🇷",mult:0.9},
  {code:"UA",name:"Ukraine",dial:"+380",flag:"🇺🇦",mult:0.8},
];
export const priceFor = (service: Service, server: Server, country: Country) =>
  Math.max(0.10, Math.round(service.base * server.priceMult * country.mult * 100) / 100);

export const fmt = (n: number) => `$${n.toFixed(2)}`;
export const maskNumber = (n: string) => n.length > 4 ? `${n.slice(0, n.length-4)}••••` : n;
export function randomNumber(country: Country) {
  const digits = () => Math.floor(100000000 + Math.random()*899999999).toString();
  if (country.code==="US"||country.code==="CA") return `+1 ${["267","571","415","212","312","702"][Math.floor(Math.random()*6)]} ${digits().slice(0,3)} ${digits().slice(3,7)}`;
  return `${country.dial} ${digits().slice(0,3)} ${digits().slice(3,6)} ${digits().slice(6)}`;
}
export const randomCode = () => Math.floor(100000 + Math.random()*899999).toString();
export const randomKey = (p="npk_") => p + Array.from({length:24},()=>"abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random()*36)]).join("");

export const ACTIVITY = [
  {time:"just now",service:"WhatsApp",number:"+1 ••• 6580",code:"483 920",server:"API Server"},
  {time:"40 sec ago",service:"Chime",number:"+1 ••• 0132",code:"296 418",server:"Real Sim · Non-VoIP"},
  {time:"1 min ago",service:"Telegram",number:"+44 ••• 0482",code:"731 205",server:"Global OTP"},
  {time:"2 min ago",service:"Google",number:"+1 ••• 618 034",code:"552 901",server:"Area Code"},
  {time:"3 min ago",service:"TikTok",number:"+1 ••• 7741",code:"884 120",server:"Global OTP"},
  {time:"5 min ago",service:"Instagram",number:"+44 ••• 2290",code:"193 847",server:"API Server"},
];

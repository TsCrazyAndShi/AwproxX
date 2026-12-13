/* Country, capital, continent. Only entries whose capital is not in dispute. */
const RAW = `Africa:Egypt=Cairo,Nigeria=Abuja,Kenya=Nairobi,Morocco=Rabat,Ethiopia=Addis Ababa,Ghana=Accra,Algeria=Algiers,Tanzania=Dodoma,Uganda=Kampala,Senegal=Dakar,Tunisia=Tunis,Angola=Luanda,Zimbabwe=Harare,Zambia=Lusaka,Mozambique=Maputo,Madagascar=Antananarivo
Asia:Japan=Tokyo,China=Beijing,India=New Delhi,South Korea=Seoul,Thailand=Bangkok,Vietnam=Hanoi,Philippines=Manila,Malaysia=Kuala Lumpur,Pakistan=Islamabad,Bangladesh=Dhaka,Nepal=Kathmandu,Saudi Arabia=Riyadh,Iran=Tehran,Iraq=Baghdad,Turkey=Ankara,Jordan=Amman,Lebanon=Beirut,Afghanistan=Kabul,Kazakhstan=Astana,Mongolia=Ulaanbaatar,Cambodia=Phnom Penh,Laos=Vientiane,Qatar=Doha,Kuwait=Kuwait City
Europe:France=Paris,Germany=Berlin,Italy=Rome,Spain=Madrid,Portugal=Lisbon,United Kingdom=London,Ireland=Dublin,Netherlands=Amsterdam,Belgium=Brussels,Switzerland=Bern,Austria=Vienna,Poland=Warsaw,Sweden=Stockholm,Norway=Oslo,Denmark=Copenhagen,Finland=Helsinki,Iceland=Reykjavik,Greece=Athens,Hungary=Budapest,Czechia=Prague,Romania=Bucharest,Ukraine=Kyiv,Russia=Moscow,Croatia=Zagreb,Serbia=Belgrade,Bulgaria=Sofia
North America:United States=Washington, D.C.,Canada=Ottawa,Mexico=Mexico City,Cuba=Havana,Jamaica=Kingston,Guatemala=Guatemala City,Costa Rica=San José,Panama=Panama City,Dominican Republic=Santo Domingo,Honduras=Tegucigalpa,Nicaragua=Managua
South America:Brazil=Brasília,Argentina=Buenos Aires,Chile=Santiago,Peru=Lima,Colombia=Bogotá,Venezuela=Caracas,Ecuador=Quito,Uruguay=Montevideo,Paraguay=Asunción
Oceania:Australia=Canberra,New Zealand=Wellington,Fiji=Suva,Papua New Guinea=Port Moresby`;

export const CONTINENTS = [];
export const PLACES = [];
for (const line of RAW.split('\n')) {
  const [continent, rest] = line.split(':');
  CONTINENTS.push(continent);
  // "Washington, D.C." contains a comma, so entries are split on commas that are followed by a country name and '='.
  for (const part of rest.split(/,(?=[A-Z][^=,]*=)/)) {
    const [country, capital] = part.split('=');
    PLACES.push({ country, capital, continent });
  }
}
// The 40 best-known places, used for Grades 3-5.
export const FAMOUS = new Set(['Egypt', 'Nigeria', 'Kenya', 'Morocco', 'Japan', 'China', 'India', 'South Korea', 'Thailand', 'Turkey', 'France', 'Germany', 'Italy', 'Spain', 'Portugal', 'United Kingdom', 'Ireland', 'Netherlands', 'Greece', 'Russia', 'Norway', 'Sweden', 'United States', 'Canada', 'Mexico', 'Cuba', 'Brazil', 'Argentina', 'Chile', 'Peru', 'Colombia', 'Australia', 'New Zealand', 'Saudi Arabia', 'Iran', 'Poland', 'Austria', 'Switzerland', 'Denmark', 'Finland']);

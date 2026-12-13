/* The 118 elements: symbol|name|mass. Brackets mark the mass number of the most stable isotope. */
const RAW = 'H|Hydrogen|1.008;He|Helium|4.0026;Li|Lithium|6.94;Be|Beryllium|9.0122;B|Boron|10.81;C|Carbon|12.011;N|Nitrogen|14.007;O|Oxygen|15.999;F|Fluorine|18.998;Ne|Neon|20.180;Na|Sodium|22.990;Mg|Magnesium|24.305;Al|Aluminum|26.982;Si|Silicon|28.085;P|Phosphorus|30.974;S|Sulfur|32.06;Cl|Chlorine|35.45;Ar|Argon|39.948;K|Potassium|39.098;Ca|Calcium|40.078;Sc|Scandium|44.956;Ti|Titanium|47.867;V|Vanadium|50.942;Cr|Chromium|51.996;Mn|Manganese|54.938;Fe|Iron|55.845;Co|Cobalt|58.933;Ni|Nickel|58.693;Cu|Copper|63.546;Zn|Zinc|65.38;Ga|Gallium|69.723;Ge|Germanium|72.630;As|Arsenic|74.922;Se|Selenium|78.971;Br|Bromine|79.904;Kr|Krypton|83.798;Rb|Rubidium|85.468;Sr|Strontium|87.62;Y|Yttrium|88.906;Zr|Zirconium|91.224;Nb|Niobium|92.906;Mo|Molybdenum|95.95;Tc|Technetium|[98];Ru|Ruthenium|101.07;Rh|Rhodium|102.91;Pd|Palladium|106.42;Ag|Silver|107.87;Cd|Cadmium|112.41;In|Indium|114.82;Sn|Tin|118.71;Sb|Antimony|121.76;Te|Tellurium|127.60;I|Iodine|126.90;Xe|Xenon|131.29;Cs|Cesium|132.91;Ba|Barium|137.33;La|Lanthanum|138.91;Ce|Cerium|140.12;Pr|Praseodymium|140.91;Nd|Neodymium|144.24;Pm|Promethium|[145];Sm|Samarium|150.36;Eu|Europium|151.96;Gd|Gadolinium|157.25;Tb|Terbium|158.93;Dy|Dysprosium|162.50;Ho|Holmium|164.93;Er|Erbium|167.26;Tm|Thulium|168.93;Yb|Ytterbium|173.05;Lu|Lutetium|174.97;Hf|Hafnium|178.49;Ta|Tantalum|180.95;W|Tungsten|183.84;Re|Rhenium|186.21;Os|Osmium|190.23;Ir|Iridium|192.22;Pt|Platinum|195.08;Au|Gold|196.97;Hg|Mercury|200.59;Tl|Thallium|204.38;Pb|Lead|207.2;Bi|Bismuth|208.98;Po|Polonium|[209];At|Astatine|[210];Rn|Radon|[222];Fr|Francium|[223];Ra|Radium|[226];Ac|Actinium|[227];Th|Thorium|232.04;Pa|Protactinium|231.04;U|Uranium|238.03;Np|Neptunium|[237];Pu|Plutonium|[244];Am|Americium|[243];Cm|Curium|[247];Bk|Berkelium|[247];Cf|Californium|[251];Es|Einsteinium|[252];Fm|Fermium|[257];Md|Mendelevium|[258];No|Nobelium|[259];Lr|Lawrencium|[266];Rf|Rutherfordium|[267];Db|Dubnium|[268];Sg|Seaborgium|[269];Bh|Bohrium|[270];Hs|Hassium|[277];Mt|Meitnerium|[278];Ds|Darmstadtium|[281];Rg|Roentgenium|[282];Cn|Copernicium|[285];Nh|Nihonium|[286];Fl|Flerovium|[289];Mc|Moscovium|[290];Lv|Livermorium|[293];Ts|Tennessine|[294];Og|Oganesson|[294]';

const inSet = (n, list) => list.includes(n);
export const CATEGORIES = {
  alkali: 'Alkali metal', alkaline: 'Alkaline earth metal', transition: 'Transition metal', post: 'Post-transition metal', metalloid: 'Metalloid',
  nonmetal: 'Reactive nonmetal', halogen: 'Halogen', noble: 'Noble gas', lanthanide: 'Lanthanide', actinide: 'Actinide', unknown: 'Unknown properties',
};

function category(n) {
  if (inSet(n, [3, 11, 19, 37, 55, 87])) return 'alkali';
  if (inSet(n, [4, 12, 20, 38, 56, 88])) return 'alkaline';
  if (inSet(n, [5, 14, 32, 33, 51, 52])) return 'metalloid';
  if (inSet(n, [1, 6, 7, 8, 15, 16, 34])) return 'nonmetal';
  if (inSet(n, [9, 17, 35, 53, 85])) return 'halogen';
  if (inSet(n, [2, 10, 18, 36, 54, 86])) return 'noble';
  if (n >= 57 && n <= 71) return 'lanthanide';
  if (n >= 89 && n <= 103) return 'actinide';
  if (n >= 109) return 'unknown';
  if ((n >= 21 && n <= 30) || (n >= 39 && n <= 48) || (n >= 72 && n <= 80) || (n >= 104 && n <= 108)) return 'transition';
  return 'post';
}

/** Grid position in the usual 18-column layout; lanthanides and actinides sit in two rows below. */
function position(n) {
  if (n === 1) return [1, 1];
  if (n === 2) return [1, 18];
  if (n <= 4) return [2, n - 2];
  if (n <= 10) return [2, n + 8];
  if (n <= 12) return [3, n - 10];
  if (n <= 18) return [3, n];
  if (n <= 36) return [4, n - 18];
  if (n <= 54) return [5, n - 36];
  if (n <= 56) return [6, n - 54];
  if (n <= 71) return [9, n - 57 + 3];
  if (n <= 86) return [6, n - 68];
  if (n <= 88) return [7, n - 86];
  if (n <= 103) return [10, n - 89 + 3];
  return [7, n - 100];
}

export const ELEMENTS = RAW.split(';').map((s, i) => {
  const [symbol, name, mass] = s.split('|');
  const n = i + 1; const [row, col] = position(n);
  return { n, symbol, name, mass, cat: category(n), row, col };
});

/**
 * Canonical service provider skills for registration, profile updates, and search.
 *
 * Groups are the source of truth: SERVICE_PROVIDER_SKILLS is derived from them, so
 * the flat list and the grouped list can never drift apart. Every skill belongs to
 * exactly one group.
 */

export interface SkillGroup {
  /** User-facing group label. */
  name: string;
  skills: readonly string[];
}

export const SKILL_GROUPS: readonly SkillGroup[] = [
  {
    name: 'Home Repair & Maintenance',
    skills: [
      'Electrician',
      'Plumber',
      'Handyman',
      'Carpenter',
      'Geyser Repair',
      'Gas Fitter',
      'Gas Stove Repair',
      'Waterproofing',
      'Roof Repair',
      'Locksmith',
      'Furniture Assembly',
      'TV Mounting',
      'Curtain & Blinds Installer',
      'Sofa Repair',
      'Wood Polish',
      'Kitchen Cabinet Maker',
      'Wallpaper Installer',
    ],
  },
  {
    name: 'Water & Sanitation',
    skills: [
      'Water Tanker Service',
      'Water Boring',
      'Water Motor Repair',
      'Water Tank Cleaning',
      'Water Filter Installer',
      'Drain & Sewerage Cleaning',
      'Septic Tank Cleaning',
      'Sanitary Work',
      'Pipe Fitting',
    ],
  },
  {
    name: 'Appliances & Electronics',
    skills: [
      'AC Technician',
      'Appliance Repair',
      'Refrigerator Repair',
      'Washing Machine Repair',
      'Microwave Repair',
      'TV Repair',
      'Mobile Repair',
      'Computer Repair',
      'UPS Repair',
      'Generator Repair',
      'Motor Winding',
      'Solar Panel Installer',
      'Solar Panel Cleaning',
      'CCTV Installer',
      'Dish & Cable Installer',
      'Internet & WiFi Installer',
    ],
  },
  {
    name: 'Construction & Finishing',
    skills: [
      'Mason',
      'Construction Worker',
      'Laborer',
      'Painter',
      'Tiler',
      'Marble Work',
      'Floor Installer',
      'False Ceiling',
      'POP Ceiling',
      'Glass Work',
      'Aluminum Work',
      'Gate Grill Maker',
      'Welder',
      'Architect Assistant',
      'Interior Designer',
    ],
  },
  {
    name: 'Cleaning & Pest Control',
    skills: [
      'Cleaner',
      'Deep Cleaning',
      'Housekeeper',
      'Sofa Cleaning',
      'Carpet Cleaning',
      'Kitchen Exhaust Cleaning',
      'Pest Control',
    ],
  },
  {
    name: 'Vehicles',
    skills: [
      'Mechanic',
      'Car Electrician',
      'Car AC Repair',
      'Denter & Painter',
      'Tyre Puncture Repair',
      'Car Washer',
      'Driver',
      'Bike Mechanic',
      'Bike Electrician',
      'Rickshaw Mechanic',
    ],
  },
  {
    name: 'Home & Personal Help',
    skills: [
      'Cook',
      'Babysitter',
      'Elder Care',
      'Laundry',
      'Ironing Service',
      'Gardener',
      'Security Guard',
      'Pet Groomer',
    ],
  },
  {
    name: 'Events & Catering',
    skills: [
      'Caterer',
      'Waiter Service',
      'Tent & Marquee Service',
      'Event Planner',
      'Photographer',
      'Videographer',
      'DJ',
      'Sound System',
      'Butcher',
    ],
  },
  {
    name: 'Beauty & Personal Care',
    skills: [
      'Beautician',
      'Barber',
      'Hair Stylist',
      'Makeup Artist',
      'Mehndi Artist',
    ],
  },
  {
    name: 'Education',
    skills: ['Tutor', 'Quran Tutor', 'Driving Instructor'],
  },
  {
    name: 'Transport & Logistics',
    skills: ['Movers', 'Loader Rickshaw', 'Courier', 'School Pick & Drop'],
  },
  {
    name: 'Tailoring & Crafts',
    skills: ['Tailor', 'Embroidery', 'Shoe Repair'],
  },
  {
    name: 'Other',
    skills: ['Technician', 'Signboard & Flex Printing'],
  },
];

/** Flat, alphabetically sorted list of every canonical skill. */
export const SERVICE_PROVIDER_SKILLS: readonly string[] = SKILL_GROUPS.flatMap(
  (group) => group.skills,
).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

/** Maximum skills a single provider may list. */
export const MAX_SKILLS_PER_PROVIDER = 3;

/**
 * Alternate spellings mapped to a canonical skill. Keys must be lowercase.
 *
 * Covers three cases:
 *  1. Roman-Urdu and Urdu terms customers actually type ("bijli wala", "nal wala").
 *  2. Retired duplicates kept so existing provider records still normalize
 *     ("Tiling" -> "Tiler", "Shifting Service" -> "Movers").
 *  3. Common English synonyms and misspellings ("fridge repair", "geezer").
 */
const SKILL_ALIASES: Readonly<Record<string, string>> = {
  // --- Retired duplicates (existing rows in the DB may still hold these) ---
  tiling: 'Tiler',
  'welding fabrication': 'Welder',
  'shifting service': 'Movers',
  'key maker': 'Locksmith',
  fumigation: 'Pest Control',
  stitching: 'Tailor',
  'lawn care': 'Gardener',

  // --- Electrical ---
  'bijli wala': 'Electrician',
  'bijli walla': 'Electrician',
  bijli: 'Electrician',
  electric: 'Electrician',
  electrical: 'Electrician',
  wiring: 'Electrician',
  'electric work': 'Electrician',

  // --- Plumbing, water, sanitation ---
  'nal wala': 'Plumber',
  nalka: 'Plumber',
  plumbing: 'Plumber',
  'pipe wala': 'Pipe Fitting',
  pipe: 'Pipe Fitting',
  sanitary: 'Sanitary Work',
  'sanitary fitting': 'Sanitary Work',
  boring: 'Water Boring',
  'boring wala': 'Water Boring',
  'tube well': 'Water Boring',
  tubewell: 'Water Boring',
  tanker: 'Water Tanker Service',
  'water tanker': 'Water Tanker Service',
  'pani ka tanker': 'Water Tanker Service',
  'water supply': 'Water Tanker Service',
  'gutter cleaning': 'Drain & Sewerage Cleaning',
  sewerage: 'Drain & Sewerage Cleaning',
  'drain cleaning': 'Drain & Sewerage Cleaning',
  'choked drain': 'Drain & Sewerage Cleaning',
  'septic tank': 'Septic Tank Cleaning',
  'water filter': 'Water Filter Installer',
  'ro plant': 'Water Filter Installer',
  'tank cleaning': 'Water Tank Cleaning',
  'motor repair': 'Water Motor Repair',
  'water pump': 'Water Motor Repair',
  'pump repair': 'Water Motor Repair',

  // --- Gas ---
  'gas wala': 'Gas Fitter',
  'gas fitting': 'Gas Fitter',
  'sui gas': 'Gas Fitter',
  'chulha repair': 'Gas Stove Repair',
  'stove repair': 'Gas Stove Repair',
  'hob repair': 'Gas Stove Repair',

  // --- Appliances & electronics ---
  ac: 'AC Technician',
  'ac wala': 'AC Technician',
  'ac repair': 'AC Technician',
  'ac installation': 'AC Technician',
  'air conditioning': 'AC Technician',
  fridge: 'Refrigerator Repair',
  'fridge repair': 'Refrigerator Repair',
  'freezer repair': 'Refrigerator Repair',
  'washing machine': 'Washing Machine Repair',
  microwave: 'Microwave Repair',
  'oven repair': 'Microwave Repair',
  geyser: 'Geyser Repair',
  geezer: 'Geyser Repair',
  'water heater': 'Geyser Repair',
  'home appliance': 'Appliance Repair',
  'lcd repair': 'TV Repair',
  'led repair': 'TV Repair',
  'tv wala': 'TV Repair',
  'tv wall mount': 'TV Mounting',
  'tv installation': 'TV Mounting',
  'phone repair': 'Mobile Repair',
  'cell phone repair': 'Mobile Repair',
  'laptop repair': 'Computer Repair',
  'pc repair': 'Computer Repair',
  ups: 'UPS Repair',
  inverter: 'UPS Repair',
  'inverter repair': 'UPS Repair',
  'battery repair': 'UPS Repair',
  generator: 'Generator Repair',
  genset: 'Generator Repair',
  armature: 'Motor Winding',
  rewinding: 'Motor Winding',
  'motor rewinding': 'Motor Winding',
  solar: 'Solar Panel Installer',
  'solar panel': 'Solar Panel Installer',
  'solar installation': 'Solar Panel Installer',
  'solar cleaning': 'Solar Panel Cleaning',
  cctv: 'CCTV Installer',
  'security camera': 'CCTV Installer',
  'camera installation': 'CCTV Installer',
  'dish antenna': 'Dish & Cable Installer',
  'dish wala': 'Dish & Cable Installer',
  'cable wala': 'Dish & Cable Installer',
  dth: 'Dish & Cable Installer',
  wifi: 'Internet & WiFi Installer',
  fiber: 'Internet & WiFi Installer',
  internet: 'Internet & WiFi Installer',

  // --- Construction & finishing ---
  mistri: 'Handyman',
  'raj mistri': 'Mason',
  karigar: 'Handyman',
  mazdoor: 'Laborer',
  construction: 'Construction Worker',
  painting: 'Painter',
  paint: 'Painter',
  'wall paint': 'Painter',
  'rang saz': 'Painter',
  carpentry: 'Carpenter',
  lakri: 'Carpenter',
  'furniture repair': 'Carpenter',
  'tile work': 'Tiler',
  'tile fitting': 'Tiler',
  marble: 'Marble Work',
  'marble polish': 'Marble Work',
  granite: 'Marble Work',
  pop: 'POP Ceiling',
  'pop work': 'POP Ceiling',
  gypsum: 'False Ceiling',
  aluminium: 'Aluminum Work',
  'aluminium work': 'Aluminum Work',
  upvc: 'Aluminum Work',
  glass: 'Glass Work',
  'glass fitting': 'Glass Work',
  'mirror work': 'Glass Work',
  grill: 'Gate Grill Maker',
  'iron grill': 'Gate Grill Maker',
  'gate maker': 'Gate Grill Maker',
  lohar: 'Gate Grill Maker',
  blacksmith: 'Gate Grill Maker',
  welding: 'Welder',
  'welding work': 'Welder',
  architect: 'Architect Assistant',
  'interior design': 'Interior Designer',
  'wooden floor': 'Floor Installer',
  'vinyl floor': 'Floor Installer',
  wallpaper: 'Wallpaper Installer',
  'water proofing': 'Waterproofing',
  leakage: 'Waterproofing',
  'roof leakage': 'Waterproofing',
  seepage: 'Waterproofing',
  'kitchen cabinet': 'Kitchen Cabinet Maker',
  'kitchen maker': 'Kitchen Cabinet Maker',

  // --- Cleaning & pest ---
  cleaning: 'Cleaner',
  safai: 'Cleaner',
  'safai wala': 'Cleaner',
  'deep clean': 'Deep Cleaning',
  housekeeping: 'Housekeeper',
  masi: 'Housekeeper',
  maid: 'Housekeeper',
  'domestic help': 'Housekeeper',
  carpet: 'Carpet Cleaning',
  'rug cleaning': 'Carpet Cleaning',
  'kitchen exhaust': 'Kitchen Exhaust Cleaning',
  'exhaust cleaning': 'Kitchen Exhaust Cleaning',
  'hood cleaning': 'Kitchen Exhaust Cleaning',
  deemak: 'Pest Control',
  termite: 'Pest Control',
  spray: 'Pest Control',
  poshish: 'Sofa Repair',
  'sofa poshish': 'Sofa Repair',
  upholstery: 'Sofa Repair',
  'polish wala': 'Wood Polish',
  'furniture polish': 'Wood Polish',
  curtain: 'Curtain & Blinds Installer',
  blinds: 'Curtain & Blinds Installer',
  'curtain fitting': 'Curtain & Blinds Installer',

  // --- Vehicles ---
  'car mechanic': 'Mechanic',
  'auto mechanic': 'Mechanic',
  'motorcycle mechanic': 'Bike Mechanic',
  'bike repair': 'Bike Mechanic',
  'motorcycle electrician': 'Bike Electrician',
  'bike wiring': 'Bike Electrician',
  'rickshaw repair': 'Rickshaw Mechanic',
  'auto rickshaw mechanic': 'Rickshaw Mechanic',
  'auto electrician': 'Car Electrician',
  'car ac': 'Car AC Repair',
  denter: 'Denter & Painter',
  'denting painting': 'Denter & Painter',
  'denter painter': 'Denter & Painter',
  'body work': 'Denter & Painter',
  puncture: 'Tyre Puncture Repair',
  'puncture wala': 'Tyre Puncture Repair',
  'tyre repair': 'Tyre Puncture Repair',
  'tire repair': 'Tyre Puncture Repair',
  'car wash': 'Car Washer',
  'car washing': 'Car Washer',
  'rent a driver': 'Driver',

  // --- Home & personal help ---
  bawarchi: 'Cook',
  chef: 'Cook',
  khansama: 'Cook',
  cooking: 'Cook',
  babysitting: 'Babysitter',
  nanny: 'Babysitter',
  aya: 'Babysitter',
  buzurg: 'Elder Care',
  dhobi: 'Laundry',
  'dry cleaning': 'Laundry',
  'press wala': 'Ironing Service',
  istri: 'Ironing Service',
  maali: 'Gardener',
  mali: 'Gardener',
  lawn: 'Gardener',
  chowkidar: 'Security Guard',
  guard: 'Security Guard',
  watchman: 'Security Guard',
  'pet grooming': 'Pet Groomer',

  // --- Events & catering ---
  catering: 'Caterer',
  waiter: 'Waiter Service',
  bearer: 'Waiter Service',
  'tent wala': 'Tent & Marquee Service',
  'tent service': 'Tent & Marquee Service',
  shamiana: 'Tent & Marquee Service',
  marquee: 'Tent & Marquee Service',
  'event management': 'Event Planner',
  photography: 'Photographer',
  videography: 'Videographer',
  'video shoot': 'Videographer',
  sound: 'Sound System',
  speaker: 'Sound System',
  qasai: 'Butcher',
  kasai: 'Butcher',

  // --- Beauty & personal care ---
  'beauty parlour': 'Beautician',
  'beauty parlor': 'Beautician',
  parlour: 'Beautician',
  facial: 'Beautician',
  threading: 'Beautician',
  waxing: 'Beautician',
  hajaam: 'Barber',
  nai: 'Barber',
  haircut: 'Barber',
  'hair cutting': 'Barber',
  'hair dresser': 'Hair Stylist',
  salon: 'Hair Stylist',
  makeup: 'Makeup Artist',
  'bridal makeup': 'Makeup Artist',
  mehndi: 'Mehndi Artist',
  henna: 'Mehndi Artist',

  // --- Education ---
  teacher: 'Tutor',
  tuition: 'Tutor',
  'home tutor': 'Tutor',
  qari: 'Quran Tutor',
  'quran teacher': 'Quran Tutor',
  nazra: 'Quran Tutor',
  'driving school': 'Driving Instructor',
  'driving teacher': 'Driving Instructor',
  'driving lessons': 'Driving Instructor',

  // --- Transport & logistics ---
  shifting: 'Movers',
  'packers and movers': 'Movers',
  packers: 'Movers',
  chingchi: 'Loader Rickshaw',
  loader: 'Loader Rickshaw',
  rickshaw: 'Loader Rickshaw',
  delivery: 'Courier',
  'school van': 'School Pick & Drop',
  'van service': 'School Pick & Drop',
  'pick and drop': 'School Pick & Drop',

  // --- Tailoring & crafts ---
  darzi: 'Tailor',
  silai: 'Tailor',
  kashida: 'Embroidery',
  mochi: 'Shoe Repair',

  // --- Other ---
  'flex printing': 'Signboard & Flex Printing',
  signboard: 'Signboard & Flex Printing',
  banner: 'Signboard & Flex Printing',
  'chabi wala': 'Locksmith',
  'lock repair': 'Locksmith',
  taala: 'Locksmith',
  'odd jobs': 'Handyman',
};

/** Canonical skills keyed by their lowercase form, for case-insensitive lookup. */
const CANONICAL_BY_LOWERCASE: ReadonlyMap<string, string> = new Map(
  SERVICE_PROVIDER_SKILLS.map((skill) => [skill.toLowerCase(), skill]),
);

/** Collapses whitespace and punctuation so "AC  Wala!" and "ac wala" match. */
function lookupKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[._/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolves free text to a canonical skill, or null when it matches nothing.
 * Accepts canonical names (any casing), Roman-Urdu terms, and retired duplicates.
 */
export function normalizeSkill(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;

  const key = lookupKey(raw);
  if (!key) return null;

  return CANONICAL_BY_LOWERCASE.get(key) ?? SKILL_ALIASES[key] ?? null;
}

export interface NormalizedSkillset {
  /** Canonical skills, de-duplicated, in the order supplied. */
  skills: string[];
  /** Entries that matched no canonical skill or alias. */
  unknown: string[];
}

/**
 * Normalizes a comma-separated skillset string. Callers should persist
 * `skills.join(', ')` so stored values stay canonical.
 */
export function normalizeSkillset(
  raw: string | null | undefined,
): NormalizedSkillset {
  const skills: string[] = [];
  const unknown: string[] = [];
  if (!raw || typeof raw !== 'string') return { skills, unknown };

  for (const part of raw.split(',')) {
    const entry = part.trim();
    if (!entry) continue;

    const canonical = normalizeSkill(entry);
    if (!canonical) {
      unknown.push(entry);
    } else if (!skills.includes(canonical)) {
      skills.push(canonical);
    }
  }

  return { skills, unknown };
}

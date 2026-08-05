/**
 * Sample data for local / QA testing.
 *
 * Creates service providers (each linked to a Consumer account, the same way
 * `POST /sp-create` does), a few standalone consumers, and reviews so providers
 * come back with ratings attached.
 *
 * Locally (needs DATABASE_URL):
 *
 *   npm run db:seed              # create or refresh sample rows
 *   npm run db:seed:clear        # remove every seeded row, leave real data alone
 *   npm run db:seed -- --dry-run # validate the fixtures without touching the DB
 *
 * On a deployed server Postgres is not exposed on the host and the runtime image
 * has no ts-node, so run the compiled build inside the backend container:
 *
 *   docker compose -f docker-compose.qa.yml exec backend-qa \
 *     node dist/scripts/seedSampleData.js
 *
 * Safe to re-run: rows are upserted by email, so a second run updates rather
 * than duplicating.
 *
 * Every seeded account uses the `@seed.hojaega.test` domain — that marker is how
 * `--clear` finds its own rows, so nothing here can delete real accounts. It also
 * means seeded emails can never collide with a live signup.
 *
 * Sign in as any of them with the account email and PIN 1122 (`POST /sp-signin`
 * for providers, `POST /consumer-signin` for consumers).
 *
 * Refuses to run against production unless --force is passed.
 */
import bcrypt from 'bcrypt';
import { prismaService } from '../services/prisma.service';
import { PAKISTAN_CITIES } from '../constants/pakistanCities';
import {
  MAX_SKILLS_PER_PROVIDER,
  normalizeSkillset,
} from '../constants/serviceProviderSkills';
import { toCanonicalContactNo } from '../utils/contactNo';
import { isProductionEnv } from '../utils/env';

/** Marker domain identifying seeded accounts. Only these rows are ever deleted. */
const SEED_EMAIL_DOMAIN = 'seed.hojaega.test';

/** Shared sign-in PIN for every seeded account. */
const SEED_PIN = '1122';

interface ProviderFixture {
  /** Local part of the account email; must be unique within this file. */
  handle: string;
  name: string;
  city: string;
  /** Canonical skills — validated against the skills constant before writing. */
  skills: string[];
  contactNo: string;
  /** Omitted means the number is public, matching the column default. */
  showContactNo?: boolean;
  experience: string;
  description: string;
}

const PROVIDER_FIXTURES: ProviderFixture[] = [
  {
    handle: 'ahmed.raza',
    name: 'Ahmed Raza',
    city: 'Karachi',
    skills: ['Electrician', 'Solar Panel Installer'],
    contactNo: '0300-1000001',
    experience: '8 years',
    description:
      'House wiring, breaker and DB board work, and solar panel installation. Available across DHA and Clifton.',
  },
  {
    handle: 'bilal.hussain',
    name: 'Bilal Hussain',
    city: 'Karachi',
    skills: ['Plumber', 'Sanitary Work', 'Pipe Fitting'],
    contactNo: '0300-1000002',
    experience: '5 years',
    description:
      'Leak repair, sanitary fitting, and full bathroom pipe work. Same-day visits for urgent leaks.',
  },
  {
    handle: 'kashif.mehmood',
    name: 'Kashif Mehmood',
    city: 'Karachi',
    skills: ['AC Technician'],
    contactNo: '0300-1000003',
    experience: '10 years',
    description:
      'Split AC installation, gas refilling, and servicing for all major brands. Free inspection before quoting.',
  },
  {
    handle: 'usman.tariq',
    name: 'Usman Tariq',
    city: 'Karachi',
    skills: ['Carpenter', 'Kitchen Cabinet Maker'],
    contactNo: '0321-1000004',
    // Prefers chat-only enquiries — exercises the hidden-number path.
    showContactNo: false,
    experience: '12 years',
    description:
      'Custom kitchen cabinets, wardrobes, and furniture repair. Works in solid wood and MDF.',
  },
  {
    handle: 'faisal.iqbal',
    name: 'Faisal Iqbal',
    city: 'Lahore',
    skills: ['Electrician', 'UPS Repair'],
    contactNo: '0321-1000005',
    experience: '6 years',
    description:
      'Wiring faults, UPS and inverter repair, and load shedding backup setups. Serving Johar Town and Model Town.',
  },
  {
    handle: 'imran.shahid',
    name: 'Imran Shahid',
    city: 'Lahore',
    skills: ['Painter', 'Wallpaper Installer'],
    contactNo: '0321-1000006',
    showContactNo: false,
    experience: '9 years',
    description:
      'Interior and exterior painting, texture work, and wallpaper installation. Neat finish, dust sheets included.',
  },
  {
    handle: 'zahid.khan',
    name: 'Zahid Khan',
    city: 'Lahore',
    skills: ['Mason', 'Tiler', 'Marble Work'],
    contactNo: '0333-1000007',
    experience: '15 years',
    description:
      'Brickwork, floor and wall tiling, and marble polishing. Team of four available for larger jobs.',
  },
  {
    handle: 'rizwan.ali',
    name: 'Rizwan Ali',
    city: 'Lahore',
    skills: ['Refrigerator Repair', 'Washing Machine Repair', 'Microwave Repair'],
    contactNo: '0333-1000008',
    experience: '7 years',
    description:
      'Home appliance repair at your doorstep. Compressor, thermostat, and drum replacements.',
  },
  {
    handle: 'saeed.akhtar',
    name: 'Saeed Akhtar',
    city: 'Islamabad',
    skills: ['Plumber', 'Geyser Repair'],
    contactNo: '0333-1000009',
    experience: '11 years',
    description:
      'Geyser installation and servicing, pipe leakages, and water motor connections in all sectors.',
  },
  {
    handle: 'noman.aslam',
    name: 'Noman Aslam',
    city: 'Islamabad',
    skills: ['CCTV Installer', 'Internet & WiFi Installer'],
    contactNo: '0345-1000010',
    experience: '4 years',
    description:
      'CCTV camera setup with mobile viewing, plus WiFi mesh and fiber router configuration.',
  },
  {
    handle: 'hamza.sheikh',
    name: 'Hamza Sheikh',
    city: 'Islamabad',
    skills: ['Handyman', 'TV Mounting', 'Furniture Assembly'],
    contactNo: '0345-1000011',
    experience: '3 years',
    description:
      'Small household jobs: TV wall mounting, flat-pack furniture assembly, shelves, and door repairs.',
  },
  {
    handle: 'adnan.yousuf',
    name: 'Adnan Yousuf',
    city: 'Rawalpindi',
    skills: ['Mechanic', 'Car AC Repair'],
    contactNo: '0345-1000012',
    experience: '13 years',
    description:
      'Engine tuning, brake and suspension work, and car AC gas refilling. Home service available.',
  },
  {
    handle: 'waqar.younis',
    name: 'Waqar Younis',
    city: 'Rawalpindi',
    skills: ['Movers', 'Loader Rickshaw'],
    contactNo: '0300-1000013',
    experience: '6 years',
    description:
      'House and office shifting with packing material, loading staff, and covered transport.',
  },
  {
    handle: 'shahid.mahmood',
    name: 'Shahid Mahmood',
    city: 'Faisalabad',
    skills: ['Welder', 'Gate Grill Maker'],
    contactNo: '0300-1000014',
    experience: '18 years',
    description:
      'Iron gates, window grills, and stair railings — made to measure and installed on site.',
  },
  {
    handle: 'tariq.javed',
    name: 'Tariq Javed',
    city: 'Faisalabad',
    skills: ['Pest Control', 'Deep Cleaning'],
    contactNo: '0300-1000015',
    experience: '5 years',
    description:
      'Termite treatment, cockroach and mosquito spray, plus post-construction deep cleaning.',
  },
  {
    handle: 'sadia.parveen',
    name: 'Sadia Parveen',
    city: 'Lahore',
    skills: ['Beautician', 'Makeup Artist', 'Mehndi Artist'],
    contactNo: '0321-1000016',
    experience: '7 years',
    description:
      'Bridal makeup, party makeup, and mehndi designs. Home service for the whole family.',
  },
  {
    handle: 'nasreen.bibi',
    name: 'Nasreen Bibi',
    city: 'Karachi',
    skills: ['Cook', 'Housekeeper'],
    contactNo: '0321-1000017',
    experience: '10 years',
    description:
      'Daily desi cooking and household help. Part-time and full-time both available.',
  },
  {
    handle: 'ayesha.siddiqui',
    name: 'Ayesha Siddiqui',
    city: 'Islamabad',
    skills: ['Tutor', 'Quran Tutor'],
    contactNo: '0333-1000018',
    experience: '4 years',
    description:
      'Home tuition for classes 1-10 (Maths and Science) and Nazra Quran for children.',
  },
  {
    handle: 'farhan.qureshi',
    name: 'Farhan Qureshi',
    city: 'Multan',
    skills: ['Electrician', 'Generator Repair', 'Motor Winding'],
    contactNo: '0333-1000019',
    experience: '14 years',
    description:
      'Generator servicing, motor rewinding, and industrial wiring for shops and small factories.',
  },
  {
    handle: 'javed.iqbal',
    name: 'Javed Iqbal',
    city: 'Multan',
    skills: ['Water Boring', 'Water Motor Repair'],
    contactNo: '0345-1000020',
    experience: '20 years',
    description:
      'Tube well boring, submersible pump installation, and water motor repair.',
  },
  {
    handle: 'asif.nawaz',
    name: 'Asif Nawaz',
    city: 'Peshawar',
    skills: ['Carpenter', 'Wood Polish', 'Sofa Repair'],
    contactNo: '0345-1000021',
    experience: '9 years',
    description:
      'Furniture polishing, sofa poshish, and door and window frame repair.',
  },
  {
    handle: 'gul.rehman',
    name: 'Gul Rehman',
    city: 'Peshawar',
    skills: ['Mobile Repair', 'Computer Repair'],
    contactNo: '0300-1000022',
    experience: '6 years',
    description:
      'Mobile screen and board repair, laptop servicing, and Windows installation.',
  },
  {
    handle: 'abdul.samad',
    name: 'Abdul Samad',
    city: 'Quetta',
    skills: ['Driver'],
    contactNo: '0300-1000023',
    experience: '12 years',
    description:
      'Experienced driver for city and intercity travel. Valid LTV licence, own vehicle optional.',
  },
  {
    handle: 'naveed.ahmed',
    name: 'Naveed Ahmed',
    city: 'Sialkot',
    skills: ['Caterer', 'Tent & Marquee Service'],
    contactNo: '0321-1000024',
    experience: '8 years',
    description:
      'Wedding and event catering with tent, stage, and seating arrangements.',
  },
];

interface ConsumerFixture {
  handle: string;
  name: string;
  city: string;
  contactNo: string;
}

/** Standalone consumers — these are the accounts that leave the reviews below. */
const CONSUMER_FIXTURES: ConsumerFixture[] = [
  {
    handle: 'sana.malik',
    name: 'Sana Malik',
    city: 'Karachi',
    contactNo: '0300-2000001',
  },
  {
    handle: 'omar.farooq',
    name: 'Omar Farooq',
    city: 'Lahore',
    contactNo: '0321-2000002',
  },
  {
    handle: 'hina.rashid',
    name: 'Hina Rashid',
    city: 'Islamabad',
    contactNo: '0333-2000003',
  },
  {
    handle: 'daniyal.aziz',
    name: 'Daniyal Aziz',
    city: 'Rawalpindi',
    contactNo: '0345-2000004',
  },
  {
    handle: 'maryam.zafar',
    name: 'Maryam Zafar',
    city: 'Faisalabad',
    contactNo: '0300-2000005',
  },
  {
    handle: 'shoaib.anwar',
    name: 'Shoaib Anwar',
    city: 'Multan',
    contactNo: '0321-2000006',
  },
];

interface ReviewFixture {
  /** Provider handle from PROVIDER_FIXTURES. */
  provider: string;
  /** Consumer handle from CONSUMER_FIXTURES. */
  consumer: string;
  rating: number;
  comment: string;
}

/**
 * At most one review per (provider, consumer) pair — the Review model has a
 * unique constraint on it.
 */
const REVIEW_FIXTURES: ReviewFixture[] = [
  {
    provider: 'ahmed.raza',
    consumer: 'sana.malik',
    rating: 5,
    comment: 'Fixed the wiring in two hours and charged exactly what he quoted.',
  },
  {
    provider: 'ahmed.raza',
    consumer: 'omar.farooq',
    rating: 4,
    comment: 'Good work on the solar panels, arrived a bit late though.',
  },
  {
    provider: 'bilal.hussain',
    consumer: 'sana.malik',
    rating: 4,
    comment: 'Sorted out the kitchen leak the same day I called.',
  },
  {
    provider: 'kashif.mehmood',
    consumer: 'sana.malik',
    rating: 5,
    comment: 'AC cooling is like new after servicing. Very professional.',
  },
  {
    provider: 'kashif.mehmood',
    consumer: 'daniyal.aziz',
    rating: 5,
    comment: 'Explained the fault clearly before starting. Highly recommended.',
  },
  {
    provider: 'usman.tariq',
    consumer: 'sana.malik',
    rating: 4,
    comment: 'Cabinets came out well, took two days longer than promised.',
  },
  {
    provider: 'faisal.iqbal',
    consumer: 'omar.farooq',
    rating: 5,
    comment: 'UPS was dead, he repaired it instead of pushing me to buy a new one.',
  },
  {
    provider: 'imran.shahid',
    consumer: 'omar.farooq',
    rating: 4,
    comment: 'Clean paint job and he covered all the furniture properly.',
  },
  {
    provider: 'zahid.khan',
    consumer: 'omar.farooq',
    rating: 5,
    comment: 'Excellent tiling work in the whole lounge. Very neat finishing.',
  },
  {
    provider: 'zahid.khan',
    consumer: 'maryam.zafar',
    rating: 3,
    comment: 'Work quality was fine but the team was noisy and left a mess.',
  },
  {
    provider: 'rizwan.ali',
    consumer: 'omar.farooq',
    rating: 4,
    comment: 'Washing machine drum replaced at a fair price.',
  },
  {
    provider: 'saeed.akhtar',
    consumer: 'hina.rashid',
    rating: 5,
    comment: 'Installed the geyser properly and checked for gas leaks afterwards.',
  },
  {
    provider: 'noman.aslam',
    consumer: 'hina.rashid',
    rating: 4,
    comment: 'Cameras working well, mobile app setup took a while.',
  },
  {
    provider: 'hamza.sheikh',
    consumer: 'hina.rashid',
    rating: 5,
    comment: 'Mounted the TV and assembled two wardrobes in one visit.',
  },
  {
    provider: 'adnan.yousuf',
    consumer: 'daniyal.aziz',
    rating: 4,
    comment: 'Honest mechanic, told me the AC only needed gas and nothing more.',
  },
  {
    provider: 'waqar.younis',
    consumer: 'daniyal.aziz',
    rating: 3,
    comment: 'Shifting went fine but one chair got scratched in transit.',
  },
  {
    provider: 'shahid.mahmood',
    consumer: 'maryam.zafar',
    rating: 5,
    comment: 'Made a beautiful main gate exactly to the design I showed him.',
  },
  {
    provider: 'tariq.javed',
    consumer: 'maryam.zafar',
    rating: 4,
    comment: 'Termite spray worked, no issues after three months.',
  },
  {
    provider: 'sadia.parveen',
    consumer: 'maryam.zafar',
    rating: 5,
    comment: 'Did my sister’s bridal makeup, everyone kept asking who the artist was.',
  },
  {
    provider: 'nasreen.bibi',
    consumer: 'sana.malik',
    rating: 5,
    comment: 'Cooks really well and is very punctual.',
  },
  {
    provider: 'ayesha.siddiqui',
    consumer: 'hina.rashid',
    rating: 5,
    comment: 'My son’s maths grades improved within a term.',
  },
  {
    provider: 'farhan.qureshi',
    consumer: 'shoaib.anwar',
    rating: 4,
    comment: 'Generator serviced properly, runs without the earlier noise.',
  },
  {
    provider: 'javed.iqbal',
    consumer: 'shoaib.anwar',
    rating: 5,
    comment: 'Boring done in one day and the pump has been trouble free.',
  },
  {
    provider: 'gul.rehman',
    consumer: 'shoaib.anwar',
    rating: 3,
    comment: 'Phone screen replaced but the touch feels slightly different.',
  },
];

const seedEmail = (handle: string): string => `${handle}@${SEED_EMAIL_DOMAIN}`;

/**
 * Fails fast on fixture mistakes — an unknown skill or an over-cap skillset would
 * otherwise produce rows that search cannot match and that the normalize script
 * would later flag as unresolved.
 */
function canonicalSkillset(fixture: ProviderFixture): string {
  const { skills, unknown } = normalizeSkillset(fixture.skills.join(', '));

  if (unknown.length > 0) {
    throw new Error(
      `Fixture "${fixture.handle}" has unknown skills: ${unknown.join(', ')}`,
    );
  }
  if (skills.length === 0) {
    throw new Error(`Fixture "${fixture.handle}" has no skills`);
  }
  if (skills.length > MAX_SKILLS_PER_PROVIDER) {
    throw new Error(
      `Fixture "${fixture.handle}" lists ${skills.length} skills, cap is ${MAX_SKILLS_PER_PROVIDER}`,
    );
  }

  return skills.join(', ');
}

function assertKnownCity(handle: string, city: string): void {
  const known = PAKISTAN_CITIES.some(
    (candidate) => candidate.toLowerCase() === city.toLowerCase(),
  );
  if (!known) {
    // Not fatal — the cities endpoint merges DB cities in — but almost always a typo.
    console.warn(`  warning: "${city}" (${handle}) is not in PAKISTAN_CITIES`);
  }
}

/**
 * Checks every fixture before a single row is written, so a typo fails the run
 * outright instead of leaving the database half seeded.
 *
 * Returns the canonical skillset per provider handle, so seed() does not have to
 * re-derive it.
 */
function validateFixtures(): Map<string, string> {
  const skillsets = new Map<string, string>();
  const handles = new Set<string>();

  for (const fixture of PROVIDER_FIXTURES) {
    if (handles.has(fixture.handle)) {
      throw new Error(`Duplicate handle "${fixture.handle}"`);
    }
    handles.add(fixture.handle);
    assertKnownCity(fixture.handle, fixture.city);
    skillsets.set(fixture.handle, canonicalSkillset(fixture));
  }

  for (const fixture of CONSUMER_FIXTURES) {
    if (handles.has(fixture.handle)) {
      // Consumers and providers share one email namespace, so handles must not clash.
      throw new Error(`Duplicate handle "${fixture.handle}"`);
    }
    handles.add(fixture.handle);
    assertKnownCity(fixture.handle, fixture.city);
  }

  const consumerHandles = new Set(CONSUMER_FIXTURES.map((f) => f.handle));
  const pairs = new Set<string>();

  for (const fixture of REVIEW_FIXTURES) {
    if (!skillsets.has(fixture.provider)) {
      throw new Error(`Review references unknown provider "${fixture.provider}"`);
    }
    if (!consumerHandles.has(fixture.consumer)) {
      throw new Error(`Review references unknown consumer "${fixture.consumer}"`);
    }
    if (!Number.isInteger(fixture.rating) || fixture.rating < 1 || fixture.rating > 5) {
      throw new Error(
        `Review for "${fixture.provider}" has invalid rating ${fixture.rating}`,
      );
    }

    // Mirrors the @@unique([serviceProviderId, consumerId]) constraint on Review.
    const pair = `${fixture.provider}|${fixture.consumer}`;
    if (pairs.has(pair)) {
      throw new Error(
        `Duplicate review: "${fixture.consumer}" reviews "${fixture.provider}" twice`,
      );
    }
    pairs.add(pair);
  }

  return skillsets;
}

/** Deletes every row created by this script. Real accounts are untouched. */
async function clear(): Promise<void> {
  const prisma = prismaService.getPrismaClient();
  const emailFilter = { email: { endsWith: `@${SEED_EMAIL_DOMAIN}` } };

  // Providers first: reviews and conversations cascade from the provider, and the
  // consumer link has to go before the linked consumer can be removed.
  const providers = await prisma.serviceProvider.deleteMany({ where: emailFilter });
  const consumers = await prisma.consumer.deleteMany({ where: emailFilter });
  const otps = await prisma.otpCode.deleteMany({ where: emailFilter });

  console.log(`Removed ${providers.count} service providers`);
  console.log(`Removed ${consumers.count} consumers`);
  console.log(`Removed ${otps.count} otp codes`);
}

async function seed(skillsets: Map<string, string>): Promise<void> {
  const prisma = prismaService.getPrismaClient();
  const hashedPin = await bcrypt.hash(SEED_PIN, 10);

  // handle -> row id, for wiring reviews up afterwards.
  const providerIds = new Map<string, number>();
  const consumerIds = new Map<string, number>();

  for (const fixture of PROVIDER_FIXTURES) {
    const email = seedEmail(fixture.handle);
    const skillset = skillsets.get(fixture.handle)!;
    const contactNo = toCanonicalContactNo(fixture.contactNo);

    // Registration creates a Consumer alongside every provider, so seeded
    // providers get the same dual account and can be used from either app side.
    const consumer = await prisma.consumer.upsert({
      where: { email },
      update: {
        name: fixture.name,
        city: fixture.city,
        contactNo,
        pin: hashedPin,
      },
      create: {
        name: fixture.name,
        city: fixture.city,
        email,
        contactNo,
        pin: hashedPin,
      },
    });

    const provider = await prisma.serviceProvider.upsert({
      where: { email },
      update: {
        name: fixture.name,
        city: fixture.city,
        skillset,
        contactNo,
        showContactNo: fixture.showContactNo ?? true,
        pin: hashedPin,
        description: fixture.description,
        experience: fixture.experience,
        isActive: true,
        status: 1,
        consumerId: consumer.id,
      },
      create: {
        name: fixture.name,
        city: fixture.city,
        skillset,
        email,
        contactNo,
        showContactNo: fixture.showContactNo ?? true,
        pin: hashedPin,
        description: fixture.description,
        experience: fixture.experience,
        isActive: true,
        status: 1,
        consumerId: consumer.id,
      },
    });

    providerIds.set(fixture.handle, provider.id);
  }
  console.log(`Service providers seeded: ${providerIds.size}`);

  for (const fixture of CONSUMER_FIXTURES) {
    const email = seedEmail(fixture.handle);
    const contactNo = toCanonicalContactNo(fixture.contactNo);

    const consumer = await prisma.consumer.upsert({
      where: { email },
      update: {
        name: fixture.name,
        city: fixture.city,
        contactNo,
        pin: hashedPin,
      },
      create: {
        name: fixture.name,
        city: fixture.city,
        email,
        contactNo,
        pin: hashedPin,
      },
    });

    consumerIds.set(fixture.handle, consumer.id);
  }
  console.log(`Consumers seeded: ${consumerIds.size}`);

  let reviewCount = 0;
  for (const fixture of REVIEW_FIXTURES) {
    // validateFixtures() already proved both handles resolve.
    const serviceProviderId = providerIds.get(fixture.provider)!;
    const consumerId = consumerIds.get(fixture.consumer)!;

    await prisma.review.upsert({
      where: {
        serviceProviderId_consumerId: { serviceProviderId, consumerId },
      },
      update: { rating: fixture.rating, comment: fixture.comment },
      create: {
        serviceProviderId,
        consumerId,
        rating: fixture.rating,
        comment: fixture.comment,
      },
    });
    reviewCount++;
  }
  console.log(`Reviews seeded: ${reviewCount}`);

  console.log(`\nAll seeded accounts use PIN ${SEED_PIN}.`);
  console.log(`Example provider sign-in: ${seedEmail(PROVIDER_FIXTURES[0]!.handle)}`);
}

/**
 * Prints the fixtures as markdown, for pasting into docs. Generated from the
 * fixtures themselves so documentation cannot drift from what is seeded.
 */
function printMarkdown(skillsets: Map<string, string>): void {
  const ratings = new Map<string, number[]>();
  for (const review of REVIEW_FIXTURES) {
    const list = ratings.get(review.provider) ?? [];
    list.push(review.rating);
    ratings.set(review.provider, list);
  }

  const average = (values: number[]): string =>
    (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2);

  console.log(`### Service providers (${PROVIDER_FIXTURES.length})\n`);
  console.log('| Name | City | Skillset | Experience | Contact | Email | Reviews | Avg |');
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const fixture of PROVIDER_FIXTURES) {
    const given = ratings.get(fixture.handle) ?? [];
    console.log(
      `| ${fixture.name} | ${fixture.city} | ${skillsets.get(fixture.handle)} ` +
        `| ${fixture.experience} | ${toCanonicalContactNo(fixture.contactNo)} ` +
        `| ${seedEmail(fixture.handle)} | ${given.length} ` +
        `| ${given.length > 0 ? average(given) : '—'} |`,
    );
  }

  console.log(`\n### Consumers (${CONSUMER_FIXTURES.length})\n`);
  console.log('| Name | City | Contact | Email |');
  console.log('| --- | --- | --- | --- |');
  for (const fixture of CONSUMER_FIXTURES) {
    console.log(
      `| ${fixture.name} | ${fixture.city} | ${toCanonicalContactNo(fixture.contactNo)} ` +
        `| ${seedEmail(fixture.handle)} |`,
    );
  }

  console.log(`\n### Reviews (${REVIEW_FIXTURES.length})\n`);
  console.log('| Provider | Reviewer | Rating | Comment |');
  console.log('| --- | --- | --- | --- |');
  const nameByHandle = new Map<string, string>([
    ...PROVIDER_FIXTURES.map((f) => [f.handle, f.name] as [string, string]),
    ...CONSUMER_FIXTURES.map((f) => [f.handle, f.name] as [string, string]),
  ]);
  for (const review of REVIEW_FIXTURES) {
    console.log(
      `| ${nameByHandle.get(review.provider)} | ${nameByHandle.get(review.consumer)} ` +
        `| ${review.rating} | ${review.comment} |`,
    );
  }

  const unreviewed = PROVIDER_FIXTURES.filter((f) => !ratings.has(f.handle));
  console.log(
    `\nProviders with no reviews (${unreviewed.length}): ` +
      `${unreviewed.map((f) => f.name).join(', ') || 'none'}`,
  );
  console.log(`Sign-in PIN for every seeded account: ${SEED_PIN}`);
  console.log(`Seed email domain: @${SEED_EMAIL_DOMAIN}`);
}

async function main(): Promise<void> {
  const skillsets = validateFixtures();

  if (process.argv.includes('--list')) {
    printMarkdown(skillsets);
    return;
  }

  if (process.argv.includes('--dry-run')) {
    console.log(
      `Fixtures valid: ${PROVIDER_FIXTURES.length} providers, ` +
        `${CONSUMER_FIXTURES.length} consumers, ${REVIEW_FIXTURES.length} reviews.`,
    );
    for (const fixture of PROVIDER_FIXTURES) {
      console.log(
        `  ${seedEmail(fixture.handle)} — ${fixture.city} — ${skillsets.get(fixture.handle)}`,
      );
    }
    console.log('\nDry run — no rows written.');
    return;
  }

  if (isProductionEnv() && !process.argv.includes('--force')) {
    console.error(
      'Refusing to seed a production database. Re-run with --force if this is intentional.',
    );
    process.exitCode = 1;
    return;
  }

  if (process.argv.includes('--clear')) {
    await clear();
    return;
  }

  await seed(skillsets);
}

main()
  .catch((error) => {
    console.error('seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prismaService.disconnect();
  });

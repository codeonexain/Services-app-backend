/**
 * One-off data migration: rewrite existing `service_providers.skillset` values to
 * their canonical form.
 *
 * Registration and profile updates now canonicalize on write, but rows created
 * before that still hold retired names ("Tiling", "Shifting Service") or free
 * text. Those rows would not match a search for the canonical skill and would
 * show up as their own category card, so they need a one-time pass.
 *
 *   npm run db:normalize-skills -- --dry-run   # report only
 *   npm run db:normalize-skills                # apply
 *
 * Rows whose skillset cannot be resolved are reported and left untouched — they
 * need a human decision, not a guess.
 */
import { prismaService } from '../services/prisma.service';
import {
  MAX_SKILLS_PER_PROVIDER,
  normalizeSkillset,
} from '../constants/serviceProviderSkills';

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const prisma = prismaService.getPrismaClient();

  const providers = await prisma.serviceProvider.findMany({
    select: { id: true, skillset: true },
  });

  let unchanged = 0;
  const updates: Array<{ id: number; from: string; to: string }> = [];
  const unresolved: Array<{ id: number; skillset: string; unknown: string[] }> = [];
  const overCap: Array<{ id: number; skillset: string; count: number }> = [];

  for (const provider of providers) {
    const current = provider.skillset ?? '';
    const { skills, unknown } = normalizeSkillset(current);

    if (unknown.length > 0) {
      unresolved.push({ id: provider.id, skillset: current, unknown });
      continue;
    }
    if (skills.length === 0) {
      unresolved.push({ id: provider.id, skillset: current, unknown: ['(empty)'] });
      continue;
    }
    if (skills.length > MAX_SKILLS_PER_PROVIDER) {
      // Report rather than silently dropping a skill the provider chose.
      overCap.push({ id: provider.id, skillset: current, count: skills.length });
    }

    const canonical = skills.join(', ');
    if (canonical === current) {
      unchanged++;
    } else {
      updates.push({ id: provider.id, from: current, to: canonical });
    }
  }

  console.log(`Scanned ${providers.length} providers`);
  console.log(`  already canonical : ${unchanged}`);
  console.log(`  to rewrite        : ${updates.length}`);
  console.log(`  unresolved        : ${unresolved.length}`);
  console.log(`  over ${MAX_SKILLS_PER_PROVIDER}-skill cap  : ${overCap.length}`);

  for (const u of updates) {
    console.log(`  #${u.id}: "${u.from}" -> "${u.to}"`);
  }
  for (const u of unresolved) {
    console.log(`  UNRESOLVED #${u.id}: "${u.skillset}" (unknown: ${u.unknown.join(', ')})`);
  }
  for (const u of overCap) {
    console.log(`  OVER CAP #${u.id}: "${u.skillset}" (${u.count} skills)`);
  }

  if (dryRun) {
    console.log('\nDry run — no rows written.');
    return;
  }

  for (const u of updates) {
    await prisma.serviceProvider.update({
      where: { id: u.id },
      data: { skillset: u.to },
    });
  }
  console.log(`\nUpdated ${updates.length} rows.`);
}

main()
  .catch((error) => {
    console.error('normalizeSkillsets failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prismaService.getPrismaClient().$disconnect();
  });

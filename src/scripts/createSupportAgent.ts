/**
 * Create (or reset the password of) a support agent account, used to sign in
 * to the in-app "Contact Us" chat inbox.
 *
 * Usage (needs DATABASE_URL):
 *
 *   npx ts-node --transpile-only src/scripts/createSupportAgent.ts \
 *     --name "Support" --email support@hojaega.pk --password 'change-me'
 */
import bcrypt from 'bcrypt';
import { prismaService } from '../services/prisma.service';

function getArg(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index !== -1 ? process.argv[index + 1] : undefined;
}

async function main() {
  const name = getArg('--name');
  const email = getArg('--email')?.trim().toLowerCase();
  const password = getArg('--password');

  if (!name || !email || !password) {
    console.error('Usage: --name <name> --email <email> --password <password>');
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const prisma = prismaService.getPrismaClient();

  const agent = await prisma.supportAgent.upsert({
    where: { email },
    create: { name, email, passwordHash },
    update: { name, passwordHash },
  });

  console.log(`Support agent ready: ${agent.email} (id ${agent.id})`);
  process.exit(0);
}

main().catch((error) => {
  console.error('Failed to create support agent:', error);
  process.exit(1);
});

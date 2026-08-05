-- Providers can choose whether their contact number is visible publicly.
-- Existing providers keep the current behaviour (number shown).
ALTER TABLE "service_providers" ADD COLUMN "showContactNo" BOOLEAN NOT NULL DEFAULT true;

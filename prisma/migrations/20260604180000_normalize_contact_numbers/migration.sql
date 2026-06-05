-- Normalize Pakistani phone numbers to canonical E.164 (+92 + last 10 digits)

UPDATE "consumers"
SET "contactNo" = '+92' || RIGHT(REGEXP_REPLACE("contactNo", '[^0-9]', '', 'g'), 10)
WHERE LENGTH(REGEXP_REPLACE("contactNo", '[^0-9]', '', 'g')) >= 10;

UPDATE "service_providers"
SET "contactNo" = '+92' || RIGHT(REGEXP_REPLACE("contactNo", '[^0-9]', '', 'g'), 10)
WHERE LENGTH(REGEXP_REPLACE("contactNo", '[^0-9]', '', 'g')) >= 10;

UPDATE "otp_codes"
SET "contactNo" = '+92' || RIGHT(REGEXP_REPLACE("contactNo", '[^0-9]', '', 'g'), 10)
WHERE LENGTH(REGEXP_REPLACE("contactNo", '[^0-9]', '', 'g')) >= 10;

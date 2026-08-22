-- Brazilian-first defaults for the Aposta Nacional vertical product.
ALTER TABLE accounts
  ALTER COLUMN default_currency SET DEFAULT 'BRL';

UPDATE accounts
SET default_currency = 'BRL'
WHERE lower(name) LIKE '%aposta nacional%';

-- Who referred the sale ("Moshe Drezner") when the channel is Referido, or where it came from for Otro.
ALTER TABLE payment_attribution ADD COLUMN referido TEXT;
ALTER TABLE client_attribution ADD COLUMN referido TEXT;

-- Enforce self-action checks and unordered connection uniqueness at the PostgreSQL level

ALTER TABLE "Connection"
ADD CONSTRAINT "Connection_no_self_check" CHECK ("requesterId" <> "recipientId");

-- Prevents reversed connection pairs (A->B and B->A) from ever coexisting
CREATE UNIQUE INDEX "Connection_unordered_pair_unique_idx"
ON "Connection" (LEAST("requesterId", "recipientId"), GREATEST("requesterId", "recipientId"));

ALTER TABLE "Endorsement"
ADD CONSTRAINT "Endorsement_no_self_check" CHECK ("endorserId" <> "recipientId");

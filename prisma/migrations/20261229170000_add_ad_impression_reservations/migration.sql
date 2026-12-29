CREATE TABLE "AdImpressionReservation" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "slotId" TEXT NOT NULL,
    "creativeId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdImpressionReservation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AdImpressionReservation_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AdImpressionReservation_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "AdSlot"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AdImpressionReservation_creativeId_fkey" FOREIGN KEY ("creativeId") REFERENCES "AdCreative"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AdImpressionReservation_campaignId_expiresAt_idx" ON "AdImpressionReservation"("campaignId", "expiresAt");
CREATE INDEX "AdImpressionReservation_slotId_idx" ON "AdImpressionReservation"("slotId");
CREATE INDEX "AdImpressionReservation_creativeId_idx" ON "AdImpressionReservation"("creativeId");

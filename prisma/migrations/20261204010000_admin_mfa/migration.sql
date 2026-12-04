-- AlterTable
ALTER TABLE "AdminUser" ADD COLUMN     "recoveryCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "totpLastStep" INTEGER,
ADD COLUMN     "totpSecretEnc" TEXT;

-- AlterTable
ALTER TABLE "AdminSession" ADD COLUMN     "mfaPending" BOOLEAN NOT NULL DEFAULT false;

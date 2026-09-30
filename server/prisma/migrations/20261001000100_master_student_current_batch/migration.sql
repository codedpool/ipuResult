ALTER TABLE `MasterStudent`
  ADD COLUMN `currentBatchId` INTEGER NULL;

CREATE INDEX `MasterStudent_currentBatchId_idx`
  ON `MasterStudent` (`currentBatchId`);

ALTER TABLE `MasterStudent`
  ADD CONSTRAINT `MasterStudent_currentBatchId_fkey`
  FOREIGN KEY (`currentBatchId`) REFERENCES `Batch` (`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;

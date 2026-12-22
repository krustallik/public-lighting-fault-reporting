import { Router } from 'express';
import * as controller from '../controllers/adminStreetLights.controller.js';
import * as importController from '../controllers/adminStreetLightsImport.controller.js';
import { importUpload } from '../middleware/upload.js';

const router = Router();

router.get('/', controller.list);
router.get('/export', controller.exportFile);
router.post('/import/preview', importUpload.single('file'), importController.importPreview);
router.get('/import/preview/:previewId', importController.getImportPreviewRows);
router.post('/import/confirm', importController.importConfirm);
router.get('/imports/:id/rows', importController.getImportRows);
router.get('/imports/:id', importController.getImportStatus);
router.get('/:id', controller.getById);
router.post('/', controller.create);
router.put('/:id', controller.update);
router.delete('/:id', controller.remove);

export default router;

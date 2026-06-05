import swaggerUi from 'swagger-ui-express';
import { Express, Request, Response } from 'express';
import { isProductionEnv } from './utils/env';

const swaggerDocument = require('../swagger.json');

export function setupSwagger(app: Express) {
  const enabled = !isProductionEnv() || process.env.ENABLE_SWAGGER === 'true';

  if (!enabled) {
    app.use('/api-docs', (_req: Request, res: Response) => {
      res.status(404).json({ success: false, message: 'Not found' });
    });
    return;
  }

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}

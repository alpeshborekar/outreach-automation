'use strict';


const { Worker } = require('bullmq');
const pool = require('../db/pool');
const companyResearcher = require('../services/companyResearcher');
const { redisConnection, QUEUE_NAMES, addJob } = require('../queues');

const researchWorker = new Worker(
  QUEUE_NAMES.RESEARCH,
  async (job) => {
    const { contactId, companyId, companyName, website } = job.data;
    console.log(`[researchWorker] Processing job ${job.id} for contact ${contactId}, company ${companyName}`);

    try {
      
      const researchData = await companyResearcher.research(companyName, website);

      await pool.query(
        `UPDATE companies
         SET description = $1,
             industry = $2,
             products = $3,
             recent_activity = $4,
             hiring_signals = $5,
             researched_at = NOW()
         WHERE id = $6`,
        [
          researchData.description,
          researchData.industry,
          researchData.products,
          researchData.recent_activity,
          researchData.hiring_signals,
          companyId,
        ]
      );

      await pool.query(
        `INSERT INTO activity_log (event_type, contact_id, message)
         VALUES ($1, $2, $3)`,
        ['company_researched', contactId, `Researched company: ${companyName}`]
      );

      await addJob(QUEUE_NAMES.EMAIL_GENERATION, 'generate-email', {
        contactId,
        companyId,
      });

      console.log(`[researchWorker] Completed job ${job.id}. Email generation queued.`);
    } catch (err) {
      console.error(`[researchWorker] Error in job ${job.id}:`, err.message);
      throw err;
    }
  },
  {
    connection: redisConnection,
    concurrency: 2, 
  }
);

researchWorker.on('completed', (job) => {
  console.log(`[researchWorker] Job ${job.id} completed successfully.`);
});

researchWorker.on('failed', (job, err) => {
  console.error(`[researchWorker] Job ${job?.id} failed:`, err.message);
});

module.exports = researchWorker;

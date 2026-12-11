import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { type OnModuleInit } from '@nestjs/common';
import { Queue } from 'bullmq';
import { ReviewsRepository } from '../reviews.repository.js';

export const PUBLISH_REVIEWS_QUEUE = 'publish-reviews';

@Processor(PUBLISH_REVIEWS_QUEUE)
export class PublishReviewsWorker extends WorkerHost implements OnModuleInit {
    constructor(
        @InjectQueue(PUBLISH_REVIEWS_QUEUE) private readonly queue: Queue,
        private readonly reviews: ReviewsRepository,
    ) {
        super();
    }

    async onModuleInit() {
        await this.queue.upsertJobScheduler(
            PUBLISH_REVIEWS_QUEUE,
            { every: 60_000 },
            {
                name: PUBLISH_REVIEWS_QUEUE,
                opts: { removeOnComplete: true, removeOnFail: 100 },
            },
        );
    }

    async process() {
        return this.reviews.publishDue();
    }
}

import { Controller, Get } from '@nestjs/common';
import { MissionCategoriesRepository } from './mission-categories.repository.js';

@Controller('categories')
export class MissionCategoriesController {
    constructor(private readonly categories: MissionCategoriesRepository) {}

    @Get()
    list() {
        return this.categories.findAll();
    }
}

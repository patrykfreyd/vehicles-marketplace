import { Module } from '@nestjs/common';
import { SearchModule } from '../search/search.module';
import { SavedController } from './saved.controller';
import { SavedService } from './saved.service';

@Module({
  imports: [SearchModule],
  controllers: [SavedController],
  providers: [SavedService],
})
export class SavedModule {}

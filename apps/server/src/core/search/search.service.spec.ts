import { Test, TestingModule } from '@nestjs/testing';
import { SearchService } from './search.service';

describe('SearchService', () => {
  let service: SearchService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [SearchService],
    })
      .useMocker(() => ({}))
      .compile();

    service = module.get<SearchService>(SearchService);
  });

  it('keeps workspace groups out of a scoped member’s suggestions', async () => {
    const result = await service.searchSuggestions(
      { query: 'engineering', includeGroups: true },
      'guest',
      'workspace',
      true,
    );
    expect(result.groups).toEqual([]);
  });
});

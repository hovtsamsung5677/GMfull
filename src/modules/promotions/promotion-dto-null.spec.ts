import { plainToInstance } from 'class-transformer';
import { UpdatePromotionDto } from './dto/update-promotion.dto';
import { UpdateStoreDto } from '../stores/dto/update-store.dto';

describe('nullable DTO fields on update', () => {
  it('preserves null and strips empty strings for promotions', () => {
    const dto = plainToInstance(UpdatePromotionDto, {
      description: '',
      buttonUrl: null,
      startsAt: null,
      storeId: null,
    });

    expect(dto.description).toBeUndefined();
    expect(dto.buttonUrl).toBeNull();
    expect(dto.startsAt).toBeNull();
    expect(dto.storeId).toBeNull();
  });

  it('preserves null for clearable store relations', () => {
    const dto = plainToInstance(UpdateStoreDto, {
      tenantId: null,
      floorId: null,
      logoAssetId: '',
      categoryId: 'clx0000000000000000000000',
    });

    expect(dto.tenantId).toBeNull();
    expect(dto.floorId).toBeNull();
    expect(dto.logoAssetId).toBeUndefined();
    expect(dto.categoryId).toBe('clx0000000000000000000000');
  });
});

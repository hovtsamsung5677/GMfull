import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from '../../modules/auth/dto/login.dto';
import { CreateStoreDto } from '../../modules/stores/dto/create-store.dto';
import { validationExceptionFactory } from './validation-error.factory';

describe('validationExceptionFactory', () => {
  it('returns Russian messages for invalid login fields', async () => {
    const errors = await validate(
      plainToInstance(LoginDto, { email: 'not-an-email', password: 'short' }),
    );

    const exception = validationExceptionFactory(errors);
    const response = exception.getResponse() as { message: string[] };

    expect(exception.getStatus()).toBe(400);
    expect(response.message).toEqual(
      expect.arrayContaining([
        expect.stringContaining('email'),
        expect.stringContaining('password'),
      ]),
    );
    expect(response.message.every((message) => /[А-Яа-яЁё]/.test(message))).toBe(true);
  });

  it('reports missing required fields as required in Russian', async () => {
    const errors = await validate(
      plainToInstance(CreateStoreDto, { name: undefined }),
    );

    const exception = validationExceptionFactory(errors);
    const response = exception.getResponse() as { message: string[] };

    expect(response.message).toEqual(
      expect.arrayContaining(['Поле «name» обязательно для заполнения']),
    );
  });

  it('falls back to a Russian message when there are no errors', () => {
    const exception = validationExceptionFactory([]);
    const response = exception.getResponse() as { message: string[] };

    expect(response.message).toEqual(['Проверьте введённые данные']);
  });
});

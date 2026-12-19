import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

type ConstraintMessageBuilder = (field: string) => string;

const CONSTRAINT_MESSAGES: Record<string, ConstraintMessageBuilder> = {
  isNotEmpty: (field) => `Поле «${field}» обязательно для заполнения`,
  isDefined: (field) => `Поле «${field}» обязательно для заполнения`,
  isString: (field) => `Поле «${field}» должно быть строкой`,
  isEmail: (field) => `Поле «${field}» должно быть корректным email-адресом`,
  isInt: (field) => `Поле «${field}» должно быть целым числом`,
  isNumber: (field) => `Поле «${field}» должно быть числом`,
  isBoolean: (field) => `Поле «${field}» должно быть логическим значением`,
  isEnum: (field) => `Поле «${field}» содержит недопустимое значение`,
  isIn: (field) => `Поле «${field}» содержит недопустимое значение`,
  isUrl: (field) => `Поле «${field}» должно быть корректной ссылкой`,
  isObject: (field) => `Поле «${field}» должно быть объектом`,
  isArray: (field) => `Поле «${field}» должно быть массивом`,
  arrayMinSize: (field) => `Поле «${field}» должно содержать больше элементов`,
  arrayMaxSize: (field) => `Поле «${field}» содержит слишком много элементов`,
  arrayUnique: (field) => `Поле «${field}» содержит повторяющиеся значения`,
  isDateString: (field) => `Поле «${field}» должно быть датой в формате ISO`,
  minLength: (field) => `Поле «${field}» слишком короткое`,
  maxLength: (field) => `Поле «${field}» слишком длинное`,
  length: (field) => `Поле «${field}» имеет недопустимую длину`,
  min: (field) => `Поле «${field}» меньше минимально допустимого значения`,
  max: (field) => `Поле «${field}» больше максимально допустимого значения`,
  matches: (field) => `Поле «${field}» имеет недопустимый формат`,
  isIdentifier: (field) => `Поле «${field}» содержит некорректный идентификатор`,
  whitelistValidation: (field) => `Поле «${field}» не поддерживается`,
};

function collectMessages(errors: ValidationError[], parentPath = ''): string[] {
  const messages: string[] = [];

  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    const constraints = error.constraints ?? {};
    const constraintKeys = Object.keys(constraints);

    if (constraintKeys.length > 0) {
      const missing = error.value === undefined || error.value === null;
      const key = constraintKeys[0];
      const builder = CONSTRAINT_MESSAGES[key];
      messages.push(
        missing && key !== 'isNotEmpty' && key !== 'isDefined' && key !== 'whitelistValidation'
          ? `Поле «${field}» обязательно для заполнения`
          : builder
            ? builder(field)
            : `Поле «${field}» заполнено некорректно`,
      );
    }

    if (error.children && error.children.length > 0) {
      messages.push(...collectMessages(error.children, field));
    }
  }

  return messages;
}

/**
 * Превращает ошибки class-validator в понятный пользователю список сообщений на русском.
 * Формат ответа остаётся прежним: { statusCode: 400, message: string[], error: 'Bad Request' }.
 */
export function validationExceptionFactory(errors: ValidationError[]): BadRequestException {
  const messages = collectMessages(errors);
  return new BadRequestException(
    messages.length > 0 ? messages : ['Проверьте введённые данные'],
  );
}

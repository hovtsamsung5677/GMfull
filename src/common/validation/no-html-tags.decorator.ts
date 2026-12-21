import { registerDecorator, ValidationOptions, ValidationArguments } from 'class-validator';

const HTML_TAG_REGEX = /<[^>]*>/;

export function NoHtmlTags(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'noHtmlTags',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown, _args: ValidationArguments) {
          if (typeof value !== 'string') {
            return true;
          }
          return !HTML_TAG_REGEX.test(value);
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} must not contain HTML tags`;
        },
      },
    });
  };
}
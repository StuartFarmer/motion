import {
  acceptsDefinition,
  type RecordProperty,
} from '../subpages/record-property';
import { isPropertyUuid } from '../subpages/property-model';

export function readTableProperty(value: unknown): RecordProperty | null {
  if (!value || typeof value !== 'object') return null;
  const property = value as RecordProperty;
  return isPropertyUuid(property.id) &&
    typeof property.name === 'string' &&
    Number.isInteger(property.revision) &&
    property.revision > 0 &&
    acceptsDefinition(property)
    ? property
    : null;
}

export const columnPropertyAttribute = {
  default: null,
  parseHTML(element: HTMLElement) {
    try {
      return readTableProperty(
        JSON.parse(element.getAttribute('data-column-property')),
      );
    } catch {
      return null;
    }
  },
  renderHTML(attrs: Record<string, unknown>) {
    const property = readTableProperty(attrs.columnProperty);
    return property ? { 'data-column-property': JSON.stringify(property) } : {};
  },
};

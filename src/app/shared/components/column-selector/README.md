# ColumnSelectorComponent

Dropdown that lets a user show or hide the columns of a table. No page of the webshop
uses it at the moment; it is kept as a shared building block.

## Files

- `column-selector.component.ts|html|scss`: the dropdown (`<app-column-selector>`).
- `column-selector.model.ts`: the `ColumnDefinition` interface.
- `src/app/core/services/column-settings.service.ts`: loads and saves the visibility
  settings in `localStorage`.

## Usage

```typescript
import { ColumnSelectorComponent, ColumnDefinition } from '@shared/components/column-selector/column-selector.component';
import { ColumnSettingsService } from '@services/column-settings.service';

readonly STORAGE_KEY = 'orders-list';
readonly DEFAULT_COLUMNS: ColumnDefinition[] = [
  { key: 'orderNumber', label: 'Order #', visible: true, locked: true },
  { key: 'status', label: 'Status', visible: true },
  { key: 'date', label: 'Date', visible: false },
];

columns = inject(ColumnSettingsService).loadColumns(this.STORAGE_KEY, this.DEFAULT_COLUMNS);
```

```html
<app-column-selector
  [columns]="columns"
  [storageKey]="STORAGE_KEY"
  (columnsChange)="onColumnsChange($event)">
</app-column-selector>
```

In `onColumnsChange`, assign the emitted array back to `columns` and call
`ColumnSettingsService.saveColumns(STORAGE_KEY, columns)`.

## API

| Member | Type | Notes |
|--------|------|-------|
| `columns` (input) | `ColumnDefinition[]` | `key`, `label`, `visible`, optional `locked` |
| `storageKey` (input) | `string` | defaults to `'table-columns'` |
| `columnsChange` (output) | `ColumnDefinition[]` | emitted after every toggle, "Select all" and "Deselect all" |

A column with `locked: true` cannot be hidden and stays visible on "Deselect all".
The dropdown closes on a click outside of it.

## Storage

`ColumnSettingsService` stores a `{ [columnKey]: boolean }` map under
`table-columns-<storageKey>` and does nothing during server-side rendering. The component
itself also writes the same map under the bare `storageKey` on every change; use the
service, not that entry, to restore settings.

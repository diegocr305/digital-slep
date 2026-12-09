import { Button } from './ui';
import { CsvTemplate, downloadCsv } from '../lib/csvTemplate';

/** Botón «Descargar planilla de ejemplo» de las cargas masivas. */
export function TemplateButton({ template, label = 'Descargar planilla de ejemplo' }: { template: CsvTemplate; label?: string }) {
  return <Button type="button" variant="secondary" onClick={() => downloadCsv(template)}>{label}</Button>;
}
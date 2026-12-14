import { AppNext } from '../AppNext';
import { resumoInicial } from '../dados-iniciais';

export default function Page() {
  return <AppNext aba="gastos" inicial={resumoInicial('gastos')} />;
}

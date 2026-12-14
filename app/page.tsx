import { AppNext } from './AppNext';
import { resumoInicial } from './dados-iniciais';

export default function Page() {
  return <AppNext aba="resumo" inicial={resumoInicial('resumo')} />;
}

import { AppNext } from '../AppNext';
import { resumoInicial } from '../dados-iniciais';

export default function Page() {
  return <AppNext aba="radar" inicial={resumoInicial('radar')} />;
}

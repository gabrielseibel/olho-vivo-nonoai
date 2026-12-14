import { AppNext } from '../AppNext';
import { pessoalInicial, resumoInicial } from '../dados-iniciais';

export default function Page() {
  return <AppNext aba="salarios" inicial={resumoInicial('salarios')} arquivos={{ pessoal: pessoalInicial() }} />;
}

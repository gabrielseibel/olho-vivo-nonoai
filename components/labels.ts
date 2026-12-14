import {
  Fuel, GraduationCap, HardHat, HeartPulse, Music4, Package, Route, Users,
  type LucideIcon,
} from 'lucide-react';
import type { Categoria, ParteSalario, StatusGasto, Regra, Vinculo } from '@/lib/types';

export const CATEGORIAS: Record<Categoria, { nome: string; curto: string; Icone: LucideIcon; cor: string; fundo: string }> = {
  obras: { nome: 'Obras e estradas', curto: 'Obras', Icone: HardHat, cor: '#7C5A2E', fundo: '#F3EBDD' },
  saude: { nome: 'Saúde', curto: 'Saúde', Icone: HeartPulse, cor: '#0E7490', fundo: '#DDF1F6' },
  educacao: { nome: 'Educação', curto: 'Educação', Icone: GraduationCap, cor: '#4338CA', fundo: '#E8E7FB' },
  eventos: { nome: 'Eventos e shows', curto: 'Eventos', Icone: Music4, cor: '#A21CAF', fundo: '#F7E6F8' },
  combustivel: { nome: 'Combustível', curto: 'Combustível', Icone: Fuel, cor: '#334155', fundo: '#E6EAF0' },
  diarias: { nome: 'Diárias de viagem', curto: 'Diárias', Icone: Route, cor: '#0369A1', fundo: '#DFEEF8' },
  folha: { nome: 'Salários e encargos', curto: 'Salários', Icone: Users, cor: '#475569', fundo: '#ECEFF3' },
  outros: { nome: 'Outros gastos', curto: 'Outros', Icone: Package, cor: '#64748B', fundo: '#F1F5F9' },
};

// "Zero jargão": como cada etapa da despesa aparece para o cidadão.
export const STATUS: Record<StatusGasto, { curto: string; longo: string; classe: string }> = {
  reservado: { curto: 'Reservado', longo: 'Reservado para pagar', classe: 'bg-slate-100 text-slate-700' },
  entregue: { curto: 'Entregue', longo: 'Serviço ou produto entregue', classe: 'bg-marca-claro text-marca' },
  pago: { curto: 'Transferido', longo: 'Dinheiro já transferido', classe: 'bg-ok-fundo text-ok' },
};

export const GLOSSARIO: { termo: string; tecnico: string; explicacao: string }[] = [
  { termo: 'Reservado para pagar', tecnico: 'Empenhado', explicacao: 'A prefeitura separou o dinheiro no orçamento para essa compra. É o primeiro passo de todo gasto.' },
  { termo: 'Serviço ou produto entregue', tecnico: 'Liquidado', explicacao: 'Um servidor conferiu que a empresa entregou o que foi comprado. Só depois disso a prefeitura pode pagar.' },
  { termo: 'Dinheiro já transferido', tecnico: 'Pago', explicacao: 'O dinheiro saiu da conta da prefeitura para quem recebeu.' },
  { termo: 'Compra sem licitação', tecnico: 'Dispensa ou inexigibilidade', explicacao: 'Compra feita sem disputa entre empresas. A lei permite em casos específicos: valores pequenos, emergência, fornecedor único, artista consagrado.' },
  { termo: 'Quem recebeu', tecnico: 'Credor ou favorecido', explicacao: 'A empresa, entidade ou pessoa que recebe o pagamento.' },
  { termo: 'Aditivo', tecnico: 'Termo aditivo', explicacao: 'Mudança num contrato já assinado: mais valor, mais prazo ou ambos. A lei limita os acréscimos de valor a 25% (50% em reformas).' },
  { termo: 'Diária', tecnico: 'Diária de viagem', explicacao: 'Valor pago ao servidor para cobrir alimentação e hospedagem quando ele viaja a trabalho.' },
  { termo: 'Salário bruto', tecnico: 'Total de proventos', explicacao: 'Tudo o que a pessoa recebeu no mês antes dos descontos (INSS, imposto de renda e outros).' },
  { termo: 'CC', tecnico: 'Cargo em comissão', explicacao: 'Cargo de confiança, de livre nomeação e exoneração pelo prefeito. Não exige concurso. O número (CC2, CC4…) é o nível do cargo.' },
  { termo: 'FG', tecnico: 'Função gratificada', explicacao: 'Valor a mais pago a um servidor que assume uma função de chefia, direção ou coordenação, além do próprio cargo.' },
];

export const VINCULOS: Record<Vinculo, { nome: string; curto: string; explicacao: string }> = {
  concursado: { nome: 'Concursados', curto: 'Concursado', explicacao: 'Servidor efetivo: entrou por concurso público.' },
  contratado: { nome: 'Contratos temporários', curto: 'Contratado', explicacao: 'Contratado por tempo determinado, sem ser servidor efetivo.' },
  cc: { nome: 'Cargos em comissão (CC)', curto: 'CC', explicacao: 'Cargo de confiança, de livre nomeação e exoneração pelo prefeito. Não exige concurso.' },
  politico: { nome: 'Prefeito, vice e secretários', curto: 'Agente político', explicacao: 'Prefeito, vice-prefeito e secretários municipais. Recebem subsídio fixado em lei.' },
  outro: { nome: 'Outros vínculos', curto: 'Outro vínculo', explicacao: 'Conselheiros tutelares e outros vínculos que o portal registra como "sem enquadramento" ou CLT.' },
  aposentado: { nome: 'Aposentados e pensionistas', curto: 'Aposentado', explicacao: 'Recebe aposentadoria, ou pensão por ser dependente de servidor falecido, paga pela previdência dos servidores do município.' },
};

export const PARTES: Record<ParteSalario, string> = {
  salario: 'Salário ou subsídio',
  adicionais: 'Adicionais (tempo de serviço, insalubridade…)',
  extras: 'Horas extras e convocações',
  gratificacoes: 'Função gratificada e gratificações',
  outros: 'Outros valores do mês',
};

export const NOME_REGRA: Record<Regra, string> = {
  compras_seguidas: 'Várias compras seguidas',
  aditivos_valor: 'Aditivo de valor',
  empresa_recente: 'Empresa aberta há pouco tempo',
  preco_unitario: 'Preço por unidade acima do usual',
  sem_licitacao_alto_valor: 'Compra sem licitação de valor alto',
  concentracao: 'Um fornecedor concentra os gastos',
};

function t(id, title, totalCount, extP = 3, intP = 3) {
  return {
    id,
    title,
    totalCount,
    phase: 'aprendendo',
    priorities: { extensivo: extP, intensivo: intP },
    defaultIncluded: true,
  };
}

function l(id, listType, moduleName, totalCount, extP = 3, intP = 3) {
  const prefix = listType === 'L1' ? 'Lista 1' : 'Lista 2';
  return {
    id,
    title: `${prefix} — ${moduleName}`,
    listType,
    totalCount,
    phase: 'praticando',
    priorities: { extensivo: extP, intensivo: intP },
    defaultIncluded: listType === 'L1',
  };
}

export const ANPEC_DISCIPLINES = [
  {
    id: 'mat',
    shortName: 'Mat',
    name: 'Matemática',
    colorKey: 'cobalt',
    defaultWeeklyGoalHours: 8,
    modules: [
      {
        id: 'mat-1',
        number: 1,
        name: '1. Funções',
        topics: [
          t('Mat|1|1', '1.1-Conjuntos', 8, 3, 1),
          t('Mat|1|2', '1.2-Introdução a Funções', 5, 3, 1),
          t('Mat|1|3', '1.3-Função Injetora', 7, 3, 1),
          t('Mat|1|4', '1.4-Função Sobrejetora', 7, 3, 1),
          t('Mat|1|5', '1.5-Função Bijetora', 6, 3, 1),
          t('Mat|1|6', '1.6-Função Inversa e Função Composta', 8, 3, 1),
          t('Mat|1|7', '1.7-Lista do Aprendendo', 8, 3, 1),
        ],
        lists: [
          l('Mat|1|L1', 'L1', '1. Funções', 14, 3, 1),
          l('Mat|1|L2', 'L2', '1. Funções', 9, 2, 1),
        ],
      },
      {
        id: 'mat-2',
        number: 2,
        name: '2. Cálculo com Uma Variável',
        topics: [
          t('Mat|2|1', '2.1-Limite', 9, 3, 1),
          t('Mat|2|2', '2.2-Continuidade', 6, 3, 1),
          t('Mat|2|3', '2.3-Introdução à Derivada', 5, 3, 1),
          t('Mat|2|4', '2.4-Derivada do Produto e do Quociente', 6, 3, 1),
          t('Mat|2|5', '2.5-Regra da Cadeia', 5, 3, 1),
          t('Mat|2|6', '2.6-Diferenciabilidade', 7, 3, 1),
          t('Mat|2|7', '2.7-Monotonicidade', 5, 3, 1),
          t('Mat|2|8', '2.8-Concavidade', 6, 3, 1),
          t('Mat|2|9', '2.9-Máximos e Mínimos Locais', 6, 3, 1),
          t('Mat|2|10', '2.10-Máximos e Mínimos Globais', 7, 3, 1),
          t('Mat|2|11', "2.11-Regra de l'Hôspital", 6, 3, 2),
          t('Mat|2|12', '2.12-Assíntotas', 5, 3, 1),
          t('Mat|2|13', '2.13-Polinômio e Série de Taylor', 6, 3, 2),
          t('Mat|2|14', '2.14-Lista do Aprendendo (Parte 1)', 10, 3, 1),
          t('Mat|2|15', '2.15-Primitivas', 5, 3, 2),
          t('Mat|2|16', '2.16-Integral Definida', 6, 3, 2),
          t('Mat|2|17', '2.17-Integral Imprópria', 7, 3, 2),
          t('Mat|2|18', '2.18-Integral por Substituição', 8, 3, 2),
          t('Mat|2|19', '2.19-Integral por Partes', 6, 3, 2),
          t('Mat|2|20', '2.20-Integral de Funções Simétricas', 5, 3, 2),
          t('Mat|2|21', '2.21-Derivada da Integral', 5, 3, 2),
          t('Mat|2|22', '2.22-Lista do Aprendendo (Parte 2)', 8, 3, 2),
        ],
        lists: [
          l('Mat|2|L1', 'L1', '2. Cálculo com Uma Variável', 29, 3, 1),
          l('Mat|2|L2', 'L2', '2. Cálculo com Uma Variável', 8, 2, 1),
        ],
      },
      {
        id: 'mat-3',
        number: 3,
        name: '3. Cálculo com Mais Variáveis',
        topics: [
          t('Mat|3|1', '3.1-Funções com Mais Variáveis', 5, 3, 2),
          t('Mat|3|2', '3.2-Derivada Parcial', 6, 3, 2),
          t('Mat|3|3', '3.3-Derivada Total', 4, 3, 2),
          t('Mat|3|4', '3.4-Derivada Direcional', 6, 3, 2),
          t('Mat|3|5', '3.5-Direção de Crescimento Máximo', 5, 3, 2),
          t('Mat|3|6', '3.6-Derivada da Função Implícita', 7, 3, 2),
          t('Mat|3|7', '3.7-Concavidade e Máximo/Mínimo', 7, 3, 2),
          t('Mat|3|8', '3.8-Otimização com Restrição de Igualdade', 4, 3, 2),
          t('Mat|3|9', '3.9-Otimização com Restrição de Desigualdade', 4, 3, 2),
          t('Mat|3|10', '3.10-Otimização de Função Cobb-Douglas', 5, 3, 2),
          t('Mat|3|11', '3.11-Otimização com Restrição sem Lagrangeano', 7, 3, 1),
          t('Mat|3|12', '3.12-Função Valor e Teorema do Envelope', 6, 3, 1),
          t('Mat|3|13', '3.13-Funções Homogêneas', 9, 3, 2),
          t('Mat|3|14', '3.14-Integral Dupla', 7, 3, 2),
          t('Mat|3|15', '3.15-Lista do Aprendendo', 12, 3, 2),
        ],
        lists: [
          l('Mat|3|L1', 'L1', '3. Cálculo com Mais Variáveis', 37, 3, 2),
          l('Mat|3|L2', 'L2', '3. Cálculo com Mais Variáveis', 14, 2, 1),
        ],
      },
      {
        id: 'mat-4',
        number: 4,
        name: '4. Sequências e Séries',
        topics: [
          t('Mat|4|1', '4.1-Introdução a Sequências', 5, 3, 1),
          t('Mat|4|2', '4.2-Convergência e Divergência', 7, 3, 1),
          t('Mat|4|3', '4.3-Introdução a Séries e Série Geométrica', 6, 3, 1),
          t('Mat|4|4', '4.4-Convergência da Sequência vs Convergência da Série', 5, 3, 1),
          t('Mat|4|5', '4.5-Teste da Comparação', 6, 3, 1),
          t('Mat|4|6', '4.6-Série Alternada e Convergência Absoluta', 5, 3, 1),
          t('Mat|4|7', '4.7-Teste da Razão e da Raiz', 6, 3, 1),
          t('Mat|4|8', '4.8-Soma Telescópica', 6, 3, 1),
          t('Mat|4|9', '4.9-Lista do Aprendendo', 7, 3, 1),
        ],
        lists: [
          l('Mat|4|L1', 'L1', '4. Sequências e Séries', 14, 3, 1),
          l('Mat|4|L2', 'L2', '4. Sequências e Séries', 4, 2, 1),
        ],
      },
      {
        id: 'mat-5',
        number: 5,
        name: '5. Equação Diferencial e em Diferenças',
        topics: [
          t('Mat|5|1', '5.1-Equação Diferencial Homogênea', 7, 3, 2),
          t('Mat|5|2', '5.2-Equação Diferencial Não-Homogênea', 6, 3, 2),
          t('Mat|5|3', '5.3-Sistema de Equações Diferenciais', 4, 3, 2),
          t('Mat|5|4', '5.4-Equação em Diferenças', 8, 3, 2),
          t('Mat|5|5', '5.5-Lista do Aprendendo', 8, 3, 2),
        ],
        lists: [
          l('Mat|5|L1', 'L1', '5. Equação Diferencial e em Diferenças', 16, 3, 2),
          l('Mat|5|L2', 'L2', '5. Equação Diferencial e em Diferenças', 3, 2, 1),
        ],
      },
      {
        id: 'mat-6',
        number: 6,
        name: '6. Álgebra Linear',
        topics: [
          t('Mat|6|1', '6.1-Paralelismo e Ortogonalidade de Vetores', 4, 3, 1),
          t('Mat|6|2', '6.2-Vetores LIs/LDs', 6, 3, 1),
          t('Mat|6|3', '6.3-Retas', 8, 3, 1),
          t('Mat|6|4', '6.4-Planos', 7, 3, 1),
          t('Mat|6|5', '6.5-Equação do Plano Tangente', 4, 3, 1),
          t('Mat|6|6', '6.6-Propriedades de Operações com Matrizes', 6, 3, 1),
          t('Mat|6|7', '6.7-Traço e Determinante', 8, 3, 1),
          t('Mat|6|8', '6.8-Classificação de Matrizes', 7, 3, 1),
          t('Mat|6|9', '6.9-Posto da Matriz', 5, 3, 1),
          t('Mat|6|10', '6.10-Sistema Linear', 8, 3, 1),
          t('Mat|6|11', '6.11-Lista do Aprendendo (Parte 1)', 8, 3, 1),
          t('Mat|6|12', '6.12-Espaço Vetorial', 6, 3, 1),
          t('Mat|6|13', '6.13-Transformação Linear', 5, 3, 1),
          t('Mat|6|14', '6.14-Autovalor e Autovetor', 8, 3, 1),
          t('Mat|6|15', '6.15-Diagonalização', 6, 3, 1),
          t('Mat|6|16', '6.16-Operadores Ortogonais e Autoadjuntos', 5, 3, 1),
          t('Mat|6|17', '6.17-Núcleo e Imagem', 7, 3, 1),
          t('Mat|6|18', '6.18-“Sinal” de Matrizes', 5, 3, 1),
          t('Mat|6|19', '6.19-Lista do Aprendendo (Parte 2)', 7, 3, 1),
        ],
        lists: [
          l('Mat|6|L1', 'L1', '6. Álgebra Linear', 25, 3, 1),
          l('Mat|6|L2', 'L2', '6. Álgebra Linear', 21, 2, 1),
        ],
      },
      {
        id: 'mat-7',
        number: 7,
        name: '7. Matemática Financeira',
        topics: [
          t('Mat|7|1', '7.1-Introdução à Matemática Financeira', 7, 3, 2),
          t('Mat|7|2', '7.2-Fluxo de Pagamento', 4, 3, 2),
          t('Mat|7|3', '7.3-Lista do Aprendendo', 3, 3, 2),
        ],
        lists: [
          l('Mat|7|L1', 'L1', '7. Matemática Financeira', 4, 3, 1),
          l('Mat|7|L2', 'L2', '7. Matemática Financeira', 3, 2, 1),
        ],
      },
    ],
  },
  {
    id: 'est',
    shortName: 'Est',
    name: 'Estatística',
    colorKey: 'emerald',
    defaultWeeklyGoalHours: 6,
    modules: [
      {
        id: 'est-1',
        number: 1,
        name: '1. Números Índices',
        topics: [
          t('Est|1|1', '1.1-Números Índices', 6, 3, 3),
          t('Est|1|2', '1.2-Propriedades dos Números Índices', 6, 3, 3),
          t('Est|1|3', '1.3-Lista do Aprendendo', 5, 3, 3),
        ],
        lists: [
          l('Est|1|L1', 'L1', '1. Números Índices', 8, 3, 3),
          l('Est|1|L2', 'L2', '1. Números Índices', 1, 3, 1),
        ],
      },
      {
        id: 'est-2',
        number: 2,
        name: '2. Distribuições Discretas',
        topics: [
          t('Est|2|1', '2.1-Introdução à Probabilidade', 6, 3, 3),
          t('Est|2|2', '2.2-Probabilidade Condicional', 7, 3, 3),
          t('Est|2|3', '2.3-Variável Aleatória Discreta', 6, 3, 3),
          t('Est|2|4', '2.4-Medidas de Dispersão', 5, 3, 3),
          t('Est|2|5', '2.5-Distribuições Discretas Importantes', 8, 3, 3),
          t('Est|2|6', '2.6-Distribuições Conjuntas', 8, 3, 3),
          t('Est|2|7', '2.7-Covariância e Correlação', 7, 3, 3),
          t('Est|2|8', '2.8-Combinação Linear de Duas ou Mais Variáveis Aleatórias', 6, 3, 3),
          t('Est|2|9', '2.9-Distribuição Hipergeométrica', 4, 3, 1),
          t('Est|2|10', '2.10-Lista do Aprendendo', 12, 3, 3),
        ],
        lists: [
          l('Est|2|L1', 'L1', '2. Distribuições Discretas', 27, 3, 3),
          l('Est|2|L2', 'L2', '2. Distribuições Discretas', 17, 3, 1),
        ],
      },
      {
        id: 'est-3',
        number: 3,
        name: '3. Distribuições Contínuas',
        topics: [
          t('Est|3|1', '3.1-Variável Aleatória Contínua', 7, 3, 3),
          t('Est|3|2', '3.2-Medidas de Posição e Dispersão', 6, 3, 3),
          t('Est|3|3', '3.3-Distribuição Uniforme', 6, 3, 3),
          t('Est|3|4', '3.4-Distribuição Normal', 6, 3, 3),
          t('Est|3|5', '3.5-Outras Distribuições Importantes', 5, 3, 3),
          t('Est|3|6', '3.6-Distribuição Conjunta', 7, 3, 3),
          t('Est|3|7', '3.7-Lista do Aprendendo', 9, 3, 3),
        ],
        lists: [
          l('Est|3|L1', 'L1', '3. Distribuições Contínuas', 25, 3, 3),
          l('Est|3|L2', 'L2', '3. Distribuições Contínuas', 4, 3, 1),
        ],
      },
      {
        id: 'est-4',
        number: 4,
        name: '4. Teoremas',
        topics: [
          t('Est|4|1', '4.1-Teorema de Tchebycheff', 6, 3, 3),
          t('Est|4|2', '4.2-Lei dos Grandes Números', 6, 3, 3),
          t('Est|4|3', '4.3-Teorema do Limite Central', 6, 3, 3),
          t('Est|4|4', '4.4-Lista do Aprendendo', 4, 3, 3),
        ],
        lists: [
          l('Est|4|L1', 'L1', '4. Teoremas', 10, 3, 3),
          l('Est|4|L2', 'L2', '4. Teoremas', 5, 3, 1),
        ],
      },
      {
        id: 'est-5',
        number: 5,
        name: '5. Inferência',
        topics: [
          t('Est|5|1', '5.1-Estimadores', 6, 3, 3),
          t('Est|5|2', '5.2-Estimadores da Variância', 4, 3, 3),
          t('Est|5|3', '5.3-Teste de Hipótese', 6, 3, 2),
          t('Est|5|4', '5.4-Teste de Hipótese com Variância Desconhecida', 5, 3, 2),
          t('Est|5|5', '5.5-Tipos de Erros', 5, 3, 2),
          t('Est|5|6', '5.6-Intervalo de Confiança', 6, 3, 2),
          t('Est|5|7', '5.7-Lista do Aprendendo', 10, 3, 2),
        ],
        lists: [
          l('Est|5|L1', 'L1', '5. Inferência', 21, 3, 2),
          l('Est|5|L2', 'L2', '5. Inferência', 9, 3, 1),
        ],
      },
      {
        id: 'est-6',
        number: 6,
        name: '6. Regressão Linear',
        topics: [
          t('Est|6|1', '6.1-Regressão Simples', 6, 3, 2),
          t('Est|6|2', '6.2-Ausência de Viés', 6, 3, 2),
          t('Est|6|3', '6.3-Variância MQO', 2, 3, 2),
          t('Est|6|4', '6.4-Regressão Múltipla', 3, 3, 2),
          t('Est|6|5', '6.5-Ajuste da Regressão', 8, 3, 2),
          t('Est|6|6', '6.6-Não Viés e Eficiência', 5, 3, 2),
          t('Est|6|7', '6.7-Consistência', 10, 3, 2),
          t('Est|6|8', '6.8-Inclusão ou Omissão de Variáveis', 5, 3, 2),
          t('Est|6|9', '6.9-Formas Funcionais', 7, 3, 2),
          t('Est|6|10', '6.10-Regressão pela Origem', 3, 3, 2),
          t('Est|6|11', '6.11-Inferência: Teste t', 5, 3, 2),
          t('Est|6|12', '6.12-Inferência: Teste F', 3, 3, 2),
          t('Est|6|13', '6.13-Dummy e Interações', 10, 3, 2),
          t('Est|6|14', '6.14-Multicolinearidade', 4, 3, 2),
          t('Est|6|15', '6.15-Problemas relacionados ao erro', 4, 3, 2),
          t('Est|6|16', '6.16-Endogeneidade', 3, 3, 2),
          t('Est|6|17', '6.17-Endogeneidade: Equações Simultâneas', 5, 3, 2),
          t('Est|6|18', '6.18-Lista do Aprendendo', 11, 3, 2),
        ],
        lists: [
          l('Est|6|L1', 'L1', '6. Regressão Linear', 29, 3, 2),
          l('Est|6|L2', 'L2', '6. Regressão Linear', 29, 3, 1),
        ],
      },
      {
        id: 'est-7',
        number: 7,
        name: '7. Série de Tempo',
        topics: [
          t('Est|7|0', '7.0-Introdução às Séries de Tempo', 1, 3, 1),
          t('Est|7|1', '7.1-MQO em Séries', 4, 3, 1),
          t('Est|7|2', '7.2-Estacionariedade', 3, 3, 1),
          t('Est|7|3', '7.3-Processo Médias Móveis', 6, 3, 1),
          t('Est|7|4', '7.4-Processo Autorregressivo', 12, 3, 1),
          t('Est|7|5', '7.5-Processo ARMA', 4, 3, 1),
          t('Est|7|6', '7.6-Processos Não-Estacionários', 7, 3, 1),
          t('Est|7|7', '7.7-Testes para Raízes Unitarias', 4, 3, 1),
          t('Est|7|8', '7.8-Lista do Aprendendo', 5, 3, 1),
        ],
        lists: [
          l('Est|7|L1', 'L1', '7. Série de Tempo', 11, 3, 2),
          l('Est|7|L2', 'L2', '7. Série de Tempo', 13, 3, 1),
        ],
      },
    ],
  },
  {
    id: 'micro',
    shortName: 'Micro',
    name: 'Microeconomia',
    colorKey: 'plum',
    defaultWeeklyGoalHours: 6,
    modules: [
      {
        id: 'micro-1',
        number: 1,
        name: '1. Consumidor',
        topics: [
          t('Micro|1|1', '1.1-Orçamento', 2, 3, 3),
          t('Micro|1|2', '1.2-Preferências', 4, 3, 3),
          t('Micro|1|3', '1.3-Taxa Marginal de Substituição', 3, 3, 3),
          t('Micro|1|4', '1.4-Utilidade', 5, 3, 3),
          t('Micro|1|5', '1.5-Utilidade Marginal', 8, 3, 3),
          t('Micro|1|6', '1.6-Exemplos', 7, 3, 3),
          t('Micro|1|7', '1.7-Preferências Homotéticas', 4, 3, 3),
          t('Micro|1|8', '1.8-Maximização', 1, 3, 3),
          t('Micro|1|9', '1.9-Exemplo Cobb-Douglas', 4, 3, 3),
          t('Micro|1|10', '1.10-Outros Exemplos', 6, 3, 3),
          t('Micro|1|11', '1.11-Tipos de Bens', 4, 3, 3),
          t('Micro|1|12', '1.12-Curvas Importantes', 5, 3, 3),
          t('Micro|1|13', '1.13-Problema Dual', 7, 3, 3),
          t('Micro|1|14', '1.14-Efeitos Renda e Substituição', 11, 3, 3),
          t('Micro|1|15', '1.15-Excedente do Consumidor', 8, 3, 3),
          t('Micro|1|16', '1.16-Elasticidade da Demanda', 7, 3, 3),
          t('Micro|1|17', '1.17-Lista do Aprendendo', 12, 3, 3),
        ],
        lists: [
          l('Micro|1|L1', 'L1', '1. Consumidor', 21, 3, 3),
          l('Micro|1|L2', 'L2', '1. Consumidor', 18, 3, 2),
        ],
      },
      {
        id: 'micro-2',
        number: 2,
        name: '2. Firma',
        topics: [
          t('Micro|2|1', '2.1-Função de Produção', 6, 3, 3),
          t('Micro|2|2', '2.2-Retorno de Escala', 10, 3, 3),
          t('Micro|2|3', '2.3-Tipos de Funções de Produção', 6, 3, 3),
          t('Micro|2|4', '2.4-Minimização de Custos', 9, 3, 3),
          t('Micro|2|5', '2.5-Funções de Custos', 14, 3, 3),
          t('Micro|2|6', '2.6-Maximização de Lucro', 3, 3, 3),
          t('Micro|2|7', '2.7-Concorrência Perfeita', 4, 3, 3),
          t('Micro|2|8', '2.8-Lista do Aprendendo', 6, 3, 3),
        ],
        lists: [
          l('Micro|2|L1', 'L1', '2. Firma', 17, 3, 3),
          l('Micro|2|L2', 'L2', '2. Firma', 16, 3, 2),
        ],
      },
      {
        id: 'micro-3',
        number: 3,
        name: '3. Equilíbrio',
        topics: [
          t('Micro|3|1', '3.1-Oferta e Demanda', 7, 3, 2),
          t('Micro|3|2', '3.2-Intervenções', 6, 3, 2),
          t('Micro|3|3', '3.3-Equilíbrio Geral', 10, 3, 2),
          t('Micro|3|4', '3.4-Equilíbrio Walrasiano', 8, 3, 2),
          t('Micro|3|5', '3.5-Teoremas', 7, 3, 2),
          t('Micro|3|6', '3.6-Lista do Aprendendo', 10, 3, 2),
        ],
        lists: [
          l('Micro|3|L1', 'L1', '3. Equilíbrio', 12, 3, 2),
          l('Micro|3|L2', 'L2', '3. Equilíbrio', 15, 3, 1),
        ],
      },
      {
        id: 'micro-4',
        number: 4,
        name: '4. Mercados',
        topics: [
          t('Micro|4|1', '4.1-Monopólio', 12, 3, 2),
          t('Micro|4|2', '4.2-Discriminação de Preços', 12, 3, 2),
          t('Micro|4|3', '4.3-Oligopólio Simultâneo', 5, 3, 2),
          t('Micro|4|4', '4.4-Oligopólio Sequencial', 5, 3, 2),
          t('Micro|4|5', '4.5-Cartel', 6, 3, 2),
          t('Micro|4|6', '4.6-Concorrência Monopolística', 6, 3, 2),
          t('Micro|4|7', '4.7-Concentração de Mercado', 5, 3, 2),
          t('Micro|4|8', '4.8-Outros tópicos em Organização Industrial', 8, 3, 2),
          t('Micro|4|9', '4.9-Lista do Aprendendo', 8, 3, 2),
        ],
        lists: [
          l('Micro|4|L1', 'L1', '4. Mercados', 20, 3, 2),
          l('Micro|4|L2', 'L2', '4. Mercados', 20, 3, 1),
        ],
      },
      {
        id: 'micro-5',
        number: 5,
        name: '5. Informação',
        topics: [
          t('Micro|5|1', '5.1-Informação Assimétrica', 4, 3, 2),
          t('Micro|5|2', '5.2-Externalidade e Soluções', 8, 3, 2),
          t('Micro|5|3', '5.3-Bens Públicos e Soluções', 11, 3, 2),
          t('Micro|5|4', '5.4-Incerteza', 9, 3, 2),
          t('Micro|5|5', '5.5-Precificação de Ativos', 5, 3, 2),
          t('Micro|5|6', '5.6-Lista do Aprendendo', 9, 3, 2),
        ],
        lists: [
          l('Micro|5|L1', 'L1', '5. Informação', 20, 3, 2),
          l('Micro|5|L2', 'L2', '5. Informação', 19, 3, 1),
        ],
      },
      {
        id: 'micro-6',
        number: 6,
        name: '6. Jogos',
        topics: [
          t('Micro|6|1', '6.1-Equilíbrio de Nash', 9, 3, 2),
          t('Micro|6|2', '6.2-Jogos Clássicos', 4, 3, 2),
          t('Micro|6|3', '6.3-Jogos de Coexistência', 3, 3, 2),
          t('Micro|6|4', '6.4-Jogos Repetidos', 6, 3, 2),
          t('Micro|6|5', '6.5-Jogos Sequenciais', 7, 3, 2),
          t('Micro|6|6', '6.6-Lista do Aprendendo', 7, 3, 2),
        ],
        lists: [
          l('Micro|6|L1', 'L1', '6. Jogos', 10, 3, 2),
          l('Micro|6|L2', 'L2', '6. Jogos', 11, 3, 1),
        ],
      },
    ],
  },
  {
    id: 'macro',
    shortName: 'Macro',
    name: 'Macroeconomia',
    colorKey: 'amber',
    defaultWeeklyGoalHours: 6,
    modules: [
      {
        id: 'macro-1',
        number: 1,
        name: '1. Conceitos Iniciais',
        topics: [
          t('Macro|1|1', '1.1-PIB', 4, 3, 3),
          t('Macro|1|2', '1.2-PIB (extensões)', 8, 3, 3),
          t('Macro|1|3', '1.3-Desemprego', 3, 3, 3),
          t('Macro|1|4', '1.4-Lista do Aprendendo', 3, 3, 3),
        ],
        lists: [],
      },
      {
        id: 'macro-2',
        number: 2,
        name: '2. Economia Monetária',
        topics: [
          t('Macro|2|1', '2.1-Moeda', 3, 3, 3),
          t('Macro|2|2', '2.2-Sistema Financeiro Monetário', 5, 3, 3),
          t('Macro|2|3', '2.3-Multiplicador da Base Monetária', 8, 3, 3),
          t('Macro|2|4', '2.4-Criação e Destruição de Meios de Pagamento', 6, 3, 3),
          t('Macro|2|5', '2.5-Teoria Quantitativa da Moeda', 4, 3, 3),
          t('Macro|2|6', '2.6-Demanda por Moeda: Juros', 6, 3, 3),
          t('Macro|2|7', '2.7-Modelo de Baumol-Tobin', 7, 3, 3),
          t('Macro|2|8', '2.8-Lista do Aprendendo', 6, 3, 3),
        ],
        lists: [
          l('Macro|2|L1', 'L1', '2. Economia Monetária', 10, 3, 3),
          l('Macro|2|L2', 'L2', '2. Economia Monetária', 7, 3, 1),
        ],
      },
      {
        id: 'macro-3',
        number: 3,
        name: '3. Finanças Públicas',
        topics: [
          t('Macro|3|1', '3.1-Definições de Déficit Público', 5, 3, 3),
          t('Macro|3|2', '3.2-Senhoriagem e Imposto Inflacionário', 3, 3, 3),
          t('Macro|3|3', '3.3-Dinâmica da Dívida Pública', 6, 3, 3),
          t('Macro|3|4', '3.4-Equivalência Ricardiana', 5, 3, 3),
          t('Macro|3|5', '3.5-Lista do Aprendendo', 4, 3, 3),
        ],
        lists: [
          l('Macro|3|L1', 'L1', '3. Finanças Públicas', 8, 3, 3),
          l('Macro|3|L2', 'L2', '3. Finanças Públicas', 4, 3, 1),
        ],
      },
      {
        id: 'macro-4',
        number: 4,
        name: '4. Modelo Clássico e Keynesiano',
        topics: [
          t('Macro|4|1', '4.1-Modelo Clássico: Oferta Agregada', 1, 3, 3),
          t('Macro|4|2', '4.2-Modelo Clássico: Demanda Agregada', 1, 3, 3),
          t('Macro|4|3', '4.3-Modelo Clássico: Juros Poupança e Investimento', 1, 3, 3),
          t('Macro|4|4', '4.4-Modelo Clássico: Política Monetária e Fiscal', 1, 3, 3),
          t('Macro|4|5', '4.5-Introdução ao Modelo Keynesiano', 1, 3, 3),
          t('Macro|4|6', '4.6-Modelo Keynesiano: Economia Fechada', 6, 3, 3),
          t('Macro|4|7', '4.7-Modelo Keynesiano: Extensões', 3, 3, 3),
          t('Macro|4|8', '4.8-Teorema de Havelmo', 2, 3, 3),
          t('Macro|4|9', '4.9-Lista do Aprendendo', 1, 3, 3),
        ],
        lists: [
          l('Macro|4|L1', 'L1', '4. Modelo Clássico e Keynesiano', 5, 3, 3),
        ],
      },
      {
        id: 'macro-5',
        number: 5,
        name: '5. Modelo IS-LM',
        topics: [
          t('Macro|5|1', '5.1-Introdução ao Modelo IS-LM', 1, 3, 3),
          t('Macro|5|2', '5.2-Curva IS', 3, 3, 3),
          t('Macro|5|3', '5.3-Curva LM', 3, 3, 3),
          t('Macro|5|4', '5.4-Política Econômica no IS-LM', 4, 3, 3),
          t('Macro|5|5', '5.5-Casos Especiais para IS e LM', 9, 3, 3),
          t('Macro|5|6', '5.6-Demanda Agregada no IS-LM', 2, 3, 3),
          t('Macro|5|7', '5.7-Efeito Fisher', 3, 3, 3),
          t('Macro|5|8', '5.8-Modelo IS-LM com Expectativas', 3, 3, 3),
          t('Macro|5|9', '5.9-Lista do Aprendendo', 6, 3, 3),
        ],
        lists: [
          l('Macro|5|L1', 'L1', '5. Modelo IS-LM', 4, 3, 3),
          l('Macro|5|L2', 'L2', '5. Modelo IS-LM', 8, 3, 1),
        ],
      },
      {
        id: 'macro-6',
        number: 6,
        name: '6. Modelo OA-DA',
        topics: [
          t('Macro|6|1', '6.1-Introdução ao Modelo OA-DA', 1, 3, 1),
          t('Macro|6|2', '6.2-Oferta Agregada', 6, 3, 1),
          t('Macro|6|3', '6.3-Política Econômica no OA-DA', 6, 3, 1),
          t('Macro|6|4', '6.4-Curva de Phillips', 4, 3, 1),
          t('Macro|6|5', '6.5-Inconsistência da Política Monetária', 7, 3, 1),
          t('Macro|6|6', '6.6-Lei de Okun e Modelo de Ciclos', 4, 3, 1),
          t('Macro|6|7', '6.7-Curva de Oferta de Lucas', 6, 3, 1),
          t('Macro|6|8', '6.8-Lista do Aprendendo', 7, 3, 1),
        ],
        lists: [
          l('Macro|6|L1', 'L1', '6. Modelo OA-DA', 12, 3, 1),
          l('Macro|6|L2', 'L2', '6. Modelo OA-DA', 10, 2, 1),
        ],
      },
      {
        id: 'macro-7',
        number: 7,
        name: '7. Macroeconomia Aberta',
        topics: [
          t('Macro|7|1', '7.1-Taxas de Câmbio: Nominal e Real', 5, 3, 3),
          t('Macro|7|2', '7.2-Paridade do Poder de Compra', 8, 3, 3),
          t('Macro|7|3', '7.3-Paridade Descoberta de Juros', 11, 3, 3),
          t('Macro|7|4', '7.4-Curvas IS e LM', 5, 3, 3),
          t('Macro|7|5', '7.5-Curva BP', 5, 3, 3),
          t('Macro|7|6', '7.6-Curva J e Condição de Marshall-Lerner', 4, 3, 3),
          t('Macro|7|7', '7.7-Política Econômica com Mobilidade Perfeita de Capitais', 7, 3, 3),
          t('Macro|7|8', '7.8-Política Econômica sem Mobilidade de Capitais', 4, 3, 3),
          t('Macro|7|9', '7.9-Política Econômica com Mobilidade Imperfeita de Capitais', 6, 3, 3),
          t('Macro|7|10', '7.10-Lista do Aprendendo', 7, 3, 3),
        ],
        lists: [
          l('Macro|7|L1', 'L1', '7. Macroeconomia Aberta', 21, 3, 3),
          l('Macro|7|L2', 'L2', '7. Macroeconomia Aberta', 16, 3, 1),
        ],
      },
      {
        id: 'macro-8',
        number: 8,
        name: '8. Consumo e Investimento',
        topics: [
          t('Macro|8|1', '8.1-Introdução aos Modelos de Consumo', 5, 3, 2),
          t('Macro|8|2', '8.2-Modelo de Renda Permanente', 4, 3, 2),
          t('Macro|8|3', '8.3-Modelo de Ciclo de Vida', 5, 3, 2),
          t('Macro|8|4', '8.4-Modelo Neoclássico de Investimento', 3, 3, 2),
          t('Macro|8|5', '8.5-Estoques', 4, 3, 2),
          t('Macro|8|6', '8.6-Q de Tobin', 6, 3, 2),
          t('Macro|8|7', '8.7-Lista do Aprendendo', 6, 3, 2),
        ],
        lists: [
          l('Macro|8|L1', 'L1', '8. Consumo e Investimento', 6, 3, 2),
          l('Macro|8|L2', 'L2', '8. Consumo e Investimento', 8, 2, 1),
        ],
      },
      {
        id: 'macro-9',
        number: 9,
        name: '9. Crescimento Econômico',
        topics: [
          t('Macro|9|1', '9.1-Modelo de Solow sem Tecnologia', 4, 3, 2),
          t('Macro|9|2', '9.2-Modelo de Solow: Complementos', 5, 3, 2),
          t('Macro|9|3', '9.3-Modelo de Solow com Tecnologia', 6, 3, 2),
          t('Macro|9|4', '9.4-Resíduo de Solow', 3, 3, 2),
          t('Macro|9|5', '9.5-Fatos de Kaldor', 1, 3, 1),
          t('Macro|9|6', '9.6-Convergência no Modelo de Solow', 1, 3, 1),
          t('Macro|9|7', '9.7-Modelo AK', 5, 3, 1),
          t('Macro|9|8', '9.8-Modelo de Capital Humano de Lucas', 5, 3, 1),
          t('Macro|9|9', '9.9-Modelo de Romer', 4, 3, 1),
          t('Macro|9|10', '9.10-Lista do Aprendendo', 7, 2, 2),
        ],
        lists: [
          l('Macro|9|L1', 'L1', '9. Crescimento Econômico', 12, 3, 2),
          l('Macro|9|L2', 'L2', '9. Crescimento Econômico', 8, 3, 1),
        ],
      },
      {
        id: 'macro-10',
        number: 10,
        name: '10. Pensamento da Macroeconomia',
        topics: [
          t('Macro|10|1', '10.1-Resumo', 1, 3, 1),
          t('Macro|10|2', '10.2-Pensamento da Macroeconomia', 1, 3, 1),
          t('Macro|10|3', '10.3-Novo Keynesianos', 15, 3, 1),
          t('Macro|10|4', '10.4-Ciclos Reais de Negócios', 15, 3, 1),
          t('Macro|10|5', '10.5-Novo Clássicos', 5, 3, 1),
          t('Macro|10|6', '10.6-Monetaristas', 3, 3, 1),
          t('Macro|10|7', '10.7-Lista do Aprendendo', 5, 3, 1),
        ],
        lists: [
          l('Macro|10|L2', 'L2', '10. Pensamento da Macroeconomia', 8, 3, 1),
        ],
      },
      {
        id: 'macro-11',
        number: 11,
        name: '11. Contabilidade Social',
        topics: [
          t('Macro|11|1', '11.1-Números índice', 10, 3, 3),
          t('Macro|11|2', '11.2-Estrutura do Balanço de Pagamentos', 2, 3, 3),
          t('Macro|11|3', '11.3-Transações Correntes', 6, 3, 3),
          t('Macro|11|4', '11.4-Conta de Capital', 4, 3, 3),
          t('Macro|11|5', '11.5-Contabilização do Balanço de Pagamentos', 6, 3, 3),
          t('Macro|11|6', '11.6-Lista do Aprendendo', 6, 3, 3),
        ],
        lists: [
          l('Macro|11|L1', 'L1', '11. Contabilidade Social', 12, 3, 3),
          l('Macro|11|L2', 'L2', '11. Contabilidade Social', 10, 2, 1),
        ],
      },
    ],
  },
];

const DISCIPLINE_MAP = new Map();
const MODULE_MAP = new Map();
const MODULE_BY_ID_MAP = new Map();
const ITEM_MAP = new Map();

for (const disc of ANPEC_DISCIPLINES) {
  DISCIPLINE_MAP.set(disc.id, disc);
  for (const mod of disc.modules) {
    MODULE_MAP.set(`${disc.id}:${mod.id}`, mod);
    MODULE_BY_ID_MAP.set(mod.id, { disc, mod });
    for (const item of [...mod.topics, ...mod.lists]) {
      ITEM_MAP.set(item.id, { disc, mod, item });
    }
  }
}

export function getDisciplineById(disciplineId) {
  return DISCIPLINE_MAP.get(disciplineId) || null;
}

export function getModuleById(disciplineId, moduleId) {
  return MODULE_MAP.get(`${disciplineId}:${moduleId}`) || null;
}

export function getModuleRefById(moduleId) {
  return MODULE_BY_ID_MAP.get(moduleId) || null;
}

export function getAllModuleItems(mod) {
  if (!mod) return [];
  return [...mod.topics, ...mod.lists];
}

export function getItemRef(itemId) {
  return ITEM_MAP.get(itemId) || null;
}

export function getItemPriority(item, strategy = 'extensivo') {
  return strategy === 'intensivo' ? item.priorities.intensivo : item.priorities.extensivo;
}

export function priorityStars(level) {
  if (level >= 3) return '✪✪✪';
  if (level === 2) return '✪✪';
  return '✪';
}

export function priorityLabel(level) {
  if (level >= 3) return 'Alta';
  if (level === 2) return 'Média';
  return 'Baixa';
}

export function getItemProgress(state, item) {
  const entry = state?.progress?.[item.id] || {};
  const doneCount = Math.max(0, Math.min(item.totalCount, Number(entry.doneCount || 0)));
  const included = entry.included !== undefined ? Boolean(entry.included) : item.defaultIncluded;
  const needsReview = Boolean(entry.needsReview);
  const note = typeof entry.note === 'string' ? entry.note : '';
  return {
    doneCount,
    included,
    needsReview,
    note,
    isDone: doneCount >= item.totalCount,
  };
}

export function createFreshAnpecState() {
  return {
    version: 2,
    settings: {
      startHour: 6,
      endHour: 23,
      pomodoroMinutes: 25,
      strategy: 'extensivo',
      studentName: '',
      weeklyActivitiesGoal: 100,
      weeklyQuestionsGoal: 100,
      disciplineGoals: {
        mat: 8,
        est: 6,
        micro: 6,
        macro: 6,
      },
    },
    progress: {},
    moduleReviews: {},
    history: {},
    blocks: [],
    questionLogs: [],
  };
}

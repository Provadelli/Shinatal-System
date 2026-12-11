# Segurança e integridade dos dados (Fase 2)

Atualizado em 11/12/2026. Ver os achados originais em [DIAGNOSTICO_INICIAL.md](DIAGNOSTICO_INICIAL.md).

## Decisões da direção (11/12/2026)

- A trilha de auditoria não pode ser apagada.
- Fundo e cotas passam a ter histórico de versões.
- Apagar avaliação de outra pessoa: só Admin e Presidente.
- Não existe backup do Firestore hoje.

## O que mudou

| Achado | Mudança | Onde | Teste |
|---|---|---|---|
| S1: trilha apagável | `logs` sem `update` nem `delete`, para qualquer papel. Toda entrada exige `criadoEm` com a hora do servidor. O botão "Excluir log" saiu da página de Atividade. | `backend/firestore.rules` (logs), `frontend/atividade.html`, `frontend/js/paginas/atividade.js` | "trilha imutável", "log sem a hora do servidor" |
| S1: log opcional na exclusão | Excluir um colaborador só passa se `logs/exclusao_{uid}` for gravado no mesmo lote. O id é amarrado ao alvo e ao tipo. | rules (usuarios, logs) | "sem o log no mesmo lote, o perfil não sai", "id reservado" |
| S2: fundo e cotas sem histórico | Cada gravação leva `versao` seguinte e uma cópia idêntica em `versoes/{n}`, imutável. Duas publicações simultâneas não se sobrescrevem: a segunda é recusada e pode ser refeita. Documentos antigos começam na versão 1. | rules (fundo, cotas), `frontend/js/fundo-service.js` | "histórico: cada gravação…", "histórico do fundo…" |
| S2: cotas apagáveis | Uma cota só sai se a pessoa não existe mais (cota órfã de quem foi excluído). O histórico dela continua. | rules (cotas) | "só a gestão grava e apaga…" |
| S3: exclusão em partes | A exclusão vai num lote só: registros de conduta, ciclos, respostas, devolutivas, cadastro pendente, diretório, perfil e log. Com histórico maior que um lote, os registros antigos saem antes e o perfil por último, então refazer completa o que faltou. | `frontend/js/gestao.js` (`excluirColaborador`), `frontend/js/avaliacao-service.js` | "Admin apaga perfil, avaliação e grava o log num lote só" |
| S4: avaliações de terceiros | O `delete` fica só com Admin e Presidente. A interface deixou de mostrar o botão a DP e RH. | rules (avaliacoes), `gestao.js` | "apagar avaliação de terceiros: só Admin e Presidente" |
| S5: rótulos sem escape | Os rótulos dos botões de confirmação passam por `escaparHTML`. | `frontend/js/ui-utils.js` | — |
| S10: aviso de compilação | `papelDoAvaliador` devolve `''` em vez de `null`. | rules | suíte de avaliação |

## O que não mudou, e por quê

- **S9 (desligados leem dados agregados):** não aplicado. Quem sai durante o ano continua com direito à cota proporcional, e o painel dessa pessoa lê o fundo para mostrar a estimativa. Exigir vínculo ativo tiraria essa informação de quem ainda vai receber.
- **Log obrigatório nas demais ações** (faltas, advertências, papéis): continua gravado pelo próprio navegador. Para tornar o log obrigatório em cada uma, seria preciso um campo de ligação em cada coleção ou uma função no servidor (Cloud Functions). Fica como pendência.
- **S6 (`style-src 'unsafe-inline'`):** depende da limpeza do CSS (G6).

## Problema antigo encontrado nesta revisão

O fechamento da nota da avaliação tenta gravar um log, mas quem fecha costuma ser o próprio colaborador, e a regra de `logs` só aceita DP, RH ou Admin. Essa gravação falha sem aviso desde que a avaliação existe. A nota em si fecha normalmente. A correção (aceitar esse tipo de log de quem fecha a própria nota) fica para a próxima rodada de regras.

## Backup

Não há backup agendado. Recomendação, que precisa do console do Firebase e de autorização:

1. Ativar o **PITR** (recuperação em um ponto no tempo, até 7 dias) no banco `(default)`.
2. Agendar um **export diário** gerenciado para um bucket do Cloud Storage com retenção de 30 dias:
   `gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=30d`
3. Testar a restauração uma vez num projeto separado e anotar o procedimento aqui.

Até lá, os históricos de versões (subfundo, fundo e cotas) e o log imutável ajudam a reconstruir o que mudou, mas não substituem um backup.

## Publicação

As mudanças nas regras e no `fundo-service.js` precisam ir **juntas**:
- Se só as regras forem publicadas, o site antigo não grava a versão e a publicação do fundo falha.
- Se só o site for, o campo `versao` é recusado pelas regras antigas.

// Um validador que reinicia perde as transações pendentes, e as seguintes de cada conta nunca entram em
// um bloco. O vigia percebe isso durante a carga, para a medição parar sem gravar um resultado inválido.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const executar = promisify(execFile);
const INTERVALO_MS = 5000;

/** Estado de cada contêiner da PoC: muda se ele parar ou reiniciar. */
export async function estadoDosConteineres(): Promise<Map<string, string>> {
  const filtro = "label=com.docker.compose.project=rehab";
  const ids = (await executar("docker", ["ps", "-aq", "--filter", filtro])).stdout.split("\n").filter(Boolean);
  const formato = "{{.Name}} {{.State.Status}} {{.State.StartedAt}}";
  const { stdout } = await executar("docker", ["inspect", "--format", formato, ...ids]);
  return new Map(
    stdout.trim().split("\n").map((linha) => {
      const [nome, ...estado] = linha.split(" ");
      return [nome!.replace(/^\/rehab-(.*)-1$/, "$1"), estado.join(" ")];
    }),
  );
}

export class ConteinerReiniciou extends Error {}

export class Vigia {
  /** Rejeita quando um contêiner para ou reinicia. */
  readonly falha: Promise<never>;
  private rejeitar!: (erro: Error) => void;
  private relogio?: NodeJS.Timeout;

  private constructor(private readonly inicial: Map<string, string>, private readonly consultar: typeof estadoDosConteineres) {
    this.falha = new Promise((_, rejeitar) => (this.rejeitar = rejeitar));
    this.falha.catch(() => {}); // pode falhar quando ninguém está esperando; conferir() acusa de novo
  }

  static async iniciar(consultar = estadoDosConteineres, intervaloMs = INTERVALO_MS): Promise<Vigia> {
    const vigia = new Vigia(await consultar(), consultar);
    vigia.relogio = setInterval(() => {
      vigia.conferir().catch((erro) => {
        // Uma consulta ao Docker que falha, sozinha, não invalida a medição.
        if (erro instanceof ConteinerReiniciou) vigia.rejeitar(erro);
      });
    }, intervaloMs);
    return vigia;
  }

  async conferir(): Promise<void> {
    const atual = await this.consultar();
    for (const [nome, estado] of this.inicial) {
      if (atual.get(nome) !== estado) {
        throw new ConteinerReiniciou(
          `o contêiner ${nome} parou ou reiniciou, provavelmente por falta de memória. A execução em ` +
            "andamento foi descartada, e a rede será recriada",
        );
      }
    }
  }

  parar() {
    clearInterval(this.relogio);
  }
}

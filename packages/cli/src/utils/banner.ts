import chalk from 'chalk';
import boxen from 'boxen';

export function getBanner(): string {
  const title = chalk.bold.cyan('QAWIRE') + chalk.dim(' — The All-Seeing AI API Testing Platform');
  const tagline = chalk.gray('Autonomous API discovery, live validation probing & business flow testing');
  
  return boxen(`${title}\n${tagline}`, {
    padding: 1,
    margin: { top: 0, bottom: 1 },
    borderStyle: 'round',
    borderColor: 'cyan',
    textAlignment: 'center',
  });
}


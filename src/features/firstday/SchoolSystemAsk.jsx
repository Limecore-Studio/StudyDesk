// The school system, asked on the first visit to Grades instead of in setup
// (StudyDesk#569): few people enter a grade on the first day.
import { useTranslation } from 'react-i18next';
import { answerFirstDay } from '../../lib/firstDay.js';
import { chooseAction } from '../../systems/index.js';
import SchoolSystemList from '../systems/SchoolSystemList.jsx';
import './firstday.css';

export default function SchoolSystemAsk({ dispatch, onDone }) {
  const { t } = useTranslation();
  const done = (action) => {
    if (action) dispatch(action);
    answerFirstDay('system');
    onDone();
  };
  return (
    <div className="fd-system">
      <h2 className="ob-step-title">{t('sys.title')}</h2>
      <p className="ob-step-desc">{t('sys.body')}</p>
      <SchoolSystemList buttons value={null} withDetails={false} onChoose={(s) => done(chooseAction(s))}
        onChooseNone={() => done({ type: 'CHOOSE_SCHOOL_SYSTEM', system: null })} />
      <button type="button" className="ob-skip" onClick={() => done(null)}>{t('sdob.skip')}</button>
    </div>
  );
}

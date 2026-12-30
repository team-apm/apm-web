'use client';

import Overwrite from '@/types/utils/Overwrite';
import { Packages } from 'apm-schema';
import path from 'path-browserify';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  FunctionFactory,
  Model,
  StylesManager,
  type QuestionPanelDynamicModel,
  type SurveyModel,
} from 'survey-core';
import 'survey-core/defaultV2.min.css';
import { bootstrapThemeName } from 'survey-core/plugins/bootstrap-integration';
import { Survey } from 'survey-react-ui';
import surveyJson from '../data/survey.json';
import ArchiveComponent from './ArchiveComponent';

type PackageData = Packages['packages'][number];

StylesManager.applyTheme(bootstrapThemeName);

// VirtualInstallation also offers the folders that hold the files.
const toArchiveEntries = (archiveFiles: string[]) =>
  archiveFiles.flatMap((file) => [
    path.normalize(file),
    path.normalize(path.dirname(file)),
  ]);

type FileRow = { archivePath?: string; filename?: string };

const toArchiveEntry = ({ archivePath, filename }: FileRow) =>
  path.join(archivePath ?? '', path.basename(filename ?? ''));

const isInArchive = (archiveEntries: string[], row: FileRow) =>
  !!row.filename && archiveEntries.includes(toArchiveEntry(row));

// The last place each archive entry was dragged to.
type ArchiveTargets = Record<string, string>;

const archiveVariables = ['archiveEntries', 'archiveTargets', 'closedWarnings'];

const getFilesQuestion = (survey: SurveyModel) =>
  survey.getQuestionByName('files') as QuestionPanelDynamicModel;

const getWarnedFiles = (survey: SurveyModel) =>
  getFilesQuestion(survey)
    .panels.filter(
      (panel) => panel.getQuestionByName('missingFromArchive').isVisible,
    )
    .map((panel) => panel.getQuestionByName('filename').value as string);

// The warnings are inside the file list, which starts collapsed.
// A list closed by the author stays closed until another file gets a warning.
const showNewWarnings = (survey: SurveyModel) => {
  const closed = (survey.getVariable('closedWarnings') ?? []) as string[];
  if (getWarnedFiles(survey).some((filename) => !closed.includes(filename)))
    getFilesQuestion(survey).expand();
};

// Used by the warning of each file row in survey.json.
FunctionFactory.Instance.register('isMissingFromArchive', (params) => {
  const [archiveEntries, archivePath, filename] = params as [
    string[]?,
    string?,
    string?,
  ];
  if (!archiveEntries || !filename) return false;
  const entry = toArchiveEntry({ archivePath, filename });
  // A folder may hold only other folders, which archiveEntries does not list.
  return !archiveEntries.some((e) => e === entry || e.startsWith(entry + '/'));
});

// Used to lock the name of each file row in survey.json. apm finds the file in the archive by that name.
// A file at the root of an archive has no archivePath, so its row alone does not tell where it came from.
FunctionFactory.Instance.register('isFromArchive', (params) => {
  const [archiveTargets, releases, latestVersion, filename] = params as [
    ArchiveTargets?,
    { version: string; file?: { target: string }[] }[]?,
    string?,
    string?,
  ];
  return (
    !!filename &&
    (Object.values(archiveTargets ?? {}).includes(filename) ||
      !!releases?.some(
        (release) =>
          release.version === latestVersion &&
          release.file?.some(({ target }) => target === filename),
      ))
  );
});

const SurveyComponent = memo(
  (props: {
    packageItem: PackageData | null;
    onComplete: (jsonObject: PackageData) => void;
  }) => {
    const [survey, setSurvey] = useState<SurveyModel>(new Model(surveyJson));
    const savedVariables = useRef<unknown[]>([]);

    type SurveyData = Overwrite<
      PackageData,
      {
        dependencies?: string;
        downloadURLs: string;
        releases: {
          version: string;
          archive: string;
          file: {
            target: string;
            hash: string;
          }[];
        }[];
      }
    >;

    useEffect(() => {
      const survey = new Model(surveyJson);
      if (props.packageItem === null) {
        survey.data = {};
      } else {
        const preData = JSON.parse(
          JSON.stringify(props.packageItem),
        ) as PackageData;

        // convert
        survey.data = {
          ...preData,
          // SurveyJS throws on a null row, which imported JSON may have.
          files: Array.isArray(preData.files)
            ? preData.files.filter((file) => file)
            : undefined,
          dependencies: preData.dependencies?.join('\n'),
          downloadURLs: preData.downloadURLs?.join('\n'),
          releases: preData.releases?.map((release) => {
            return { version: release.version, ...release.integrity };
          }),
        };
      }

      // Saving rebuilds the survey while the dropped archive stays on the page.
      archiveVariables.forEach((name, i) =>
        survey.setVariable(name, savedVariables.current[i]),
      );
      savedVariables.current = [];

      const filesQuestion = getFilesQuestion(survey);
      filesQuestion.registerPropertyChangedHandlers(['state'], () => {
        if (filesQuestion.isCollapsed)
          survey.setVariable('closedWarnings', getWarnedFiles(survey));
      });
      showNewWarnings(survey);

      survey.onComplete.add((s) => {
        savedVariables.current = archiveVariables.map(
          (name) => s.getVariable(name) as unknown,
        );
        const { dependencies, downloadURLs, releases, ...rest } =
          s.data as SurveyData;
        const newData = { ...rest } as PackageData;
        // convert
        if (dependencies)
          newData.dependencies = dependencies.trim().split(/\n/);
        newData.downloadURLs = downloadURLs.trim().split(/\n/) as [
          string,
          ...string[],
        ];
        if (releases)
          newData.releases = releases.map((release) => {
            return {
              version: release.version,
              integrity: {
                archive: release.archive,
                file:
                  release.version === rest.latestVersion
                    ? (release.file ?? []).filter(({ target }) =>
                        rest.files?.some((f) => f.filename === target),
                      )
                    : release.file,
              },
            };
          });

        props.onComplete(newData);
      });

      setSurvey(survey);
    }, [props, props.packageItem]);

    const archiveComplete = useCallback(
      (
        filesJson: SurveyData['files'],
        release: {
          integrity: {
            archive: string;
            file: {
              hash: string;
              target: string;
            }[];
          };
        },
        archiveFiles: string[],
      ) => {
        const packageItem = { ...(survey.data as SurveyData) };
        const oldFiles = packageItem.files ?? [];
        const archiveEntries = toArchiveEntries(archiveFiles);
        const archiveTargets = (survey.getVariable('archiveTargets') ??
          {}) as ArchiveTargets;
        // Only rows placed by dragging count as moved: published packages list the old location of a file as isObsolete.
        const findMovedRow = (file: FileRow) =>
          oldFiles.find(
            (old) =>
              !old.isObsolete &&
              old.filename !== file.filename &&
              old.filename === archiveTargets[toArchiveEntry(file)] &&
              toArchiveEntry(old) === toArchiveEntry(file),
          );
        const movedRows = filesJson.map(findMovedRow);
        packageItem.files = [
          ...filesJson.map((file, i) => {
            const moved = movedRows[i];
            const placed = oldFiles.find(
              (old) => old.filename === file.filename,
            );
            // A moved file must not take the flags of a row for another file.
            const isOtherFile =
              moved &&
              placed &&
              !placed.isObsolete &&
              toArchiveEntry(placed) !== toArchiveEntry(file);
            return { ...(isOtherFile ? {} : placed), ...moved, ...file };
          }),
          // Each drag reports only the files dragged so far, so flagged rows stay to keep their flags.
          // Rows that are not in the archive stay too: the author may have added them by hand.
          ...oldFiles.filter(
            (old) =>
              !filesJson.some((file) => file.filename === old.filename) &&
              !movedRows.includes(old) &&
              (old.isUninstallOnly ||
                old.isInstallOnly ||
                old.isObsolete ||
                !isInArchive(archiveEntries, old)),
          ),
        ];
        if (packageItem?.latestVersion) {
          if (!packageItem?.releases) packageItem.releases = [];
          packageItem.releases = packageItem.releases.filter(
            (r) => r.version !== packageItem.latestVersion,
          );
          packageItem.releases.push({
            ...release.integrity,
            version: packageItem.latestVersion,
          });
        }
        survey.data = packageItem;
        survey.setVariable('archiveEntries', archiveEntries);
        survey.setVariable('archiveTargets', {
          ...archiveTargets,
          ...Object.fromEntries(
            filesJson.map((file) => [toArchiveEntry(file), file.filename]),
          ),
        });
        showNewWarnings(survey);
      },
      [survey],
    );

    const archiveLoad = useCallback(
      (archiveFiles: string[]) => {
        survey.setVariable('archiveEntries', toArchiveEntries(archiveFiles));
        survey.setVariable('archiveTargets', {});
        survey.setVariable('closedWarnings', []);
        showNewWarnings(survey);
      },
      [survey],
    );

    return (
      <div>
        {survey && <Survey model={survey} />}
        <div className="p-3">
          <h5>インストール時にコピーするファイルの指定</h5>
          <div>
            <p>
              「パッケージの最新バージョン」に指定したバージョンのzipファイル（またはファイル）を
              {survey &&
                (survey.data as SurveyData).downloadURLs &&
                (survey.data as SurveyData).downloadURLs
                  .trim()
                  .split(/\n/)[0] && (
                  <a
                    className=""
                    href={
                      (survey.data as SurveyData).downloadURLs
                        .trim()
                        .split(/\n/)[0]
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    ダウンロードして
                  </a>
                )}
              点線の欄にドロップします。左の欄に追加されたファイルを右の欄へ移動することでコピーするファイルを指定できます。
            </p>
          </div>
          <ArchiveComponent onLoad={archiveLoad} onComplete={archiveComplete} />
        </div>
      </div>
    );
  },
);
export default SurveyComponent;

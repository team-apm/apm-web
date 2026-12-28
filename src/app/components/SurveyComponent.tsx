'use client';
import Overwrite from '@/types/utils/Overwrite';
import { Packages } from 'apm-schema';
import path from 'path-browserify';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  FunctionFactory,
  Model,
  StylesManager,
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

const isInArchive = (
  archiveEntries: string[],
  { archivePath, filename }: { archivePath?: string; filename?: string },
) =>
  !!filename &&
  archiveEntries.includes(
    path.join(archivePath ?? '', path.basename(filename)),
  );

// Used by the warning of each file row in survey.json.
FunctionFactory.Instance.register('isMissingFromArchive', (params) => {
  const [archiveEntries, archivePath, filename] = params as [
    string[]?,
    string?,
    string?,
  ];
  return (
    !!archiveEntries &&
    !!filename &&
    !isInArchive(archiveEntries, { archivePath, filename })
  );
});

const SurveyComponent = memo(
  (props: {
    packageItem: PackageData | null;
    onComplete: (jsonObject: PackageData) => void;
  }) => {
    const [survey, setSurvey] = useState<SurveyModel>(new Model(surveyJson));
    const savedArchiveEntries = useRef<unknown>(undefined);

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
          dependencies: preData.dependencies?.join('\n'),
          downloadURLs: preData.downloadURLs.join('\n'),
          releases: preData.releases?.map((release) => {
            return { version: release.version, ...release.integrity };
          }),
        };
      }

      // Saving rebuilds the survey while the dropped archive stays on the page.
      survey.setVariable('archiveEntries', savedArchiveEntries.current);
      savedArchiveEntries.current = undefined;

      survey.onComplete.add((s) => {
        savedArchiveEntries.current = s.getVariable('archiveEntries');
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
        packageItem.files = [
          ...filesJson.map((file) => ({
            ...oldFiles.find((old) => old.filename === file.filename),
            ...file,
          })),
          // Each drag reports only the files dragged so far, so flagged rows stay to keep their flags.
          // Rows that are not in the archive stay too: the author may have added them by hand.
          ...oldFiles.filter(
            (old) =>
              !filesJson.some((file) => file.filename === old.filename) &&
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
      },
      [survey],
    );

    const archiveLoad = useCallback(
      (archiveFiles: string[]) =>
        survey.setVariable('archiveEntries', toArchiveEntries(archiveFiles)),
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

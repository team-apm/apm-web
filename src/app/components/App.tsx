'use client';

import 'bootstrap/dist/css/bootstrap.min.css';
import './main.css';
import 'bootstrap/dist/js/bootstrap.bundle.min.js';
import 'bootstrap-icons/font/bootstrap-icons.css';
import type { List, Packages } from 'apm-schema';
import React, { useCallback, useEffect, useState } from 'react';
import './App.css';
import { Modal } from 'bootstrap';
import Fuse from 'fuse.js';
import SurveyComponent from './SurveyComponent';

type PackageData = Packages['packages'][number];

const dataUrl = 'https://cdn.jsdelivr.net/gh/team-apm/apm-data@main/v3/';

async function fetchData<T>(path: string) {
  const response = await fetch(dataUrl + path);
  if (!response.ok) throw new Error(`${response.status} ${response.url}`);
  return (await response.json()) as T;
}

async function fetchPackages() {
  const list = await fetchData<List>('list.json');
  const files = await Promise.allSettled(
    list.packages.map(({ path }) => fetchData<Packages>(path)),
  );
  return Object.fromEntries(
    files
      .flatMap((file) => {
        if (file.status === 'fulfilled') return file.value.packages;
        console.error(file.reason);
        return [];
      })
      .map((p) => [p.id, p]),
  );
}

const formsUrl =
  'https://docs.google.com/forms/d/e/1FAIpQLSfxQWxsCp9QQYHpe9oxL4gZEdJmMVQxFZijXKI1NmygeHgHkg/viewform?usp=pp_url';
const formsAttribute = { name: 'entry.1336975935', data: 'entry.447338863' };

const requiredFields = {
  id: 'id',
  developer: '作者名',
  downloadURLs: 'ダウンロードページのURL',
  name: 'パッケージ名',
  pageURL: '紹介ページのURL',
  overview: '概要',
  description: '説明',
  latestVersion: 'パッケージの最新バージョン',
  files: 'ファイルの一覧',
};

// Runs for every draft on each render. Imported JSON is not validated, so a throw here would lock the author out.
function getEmptyFields(p: Partial<PackageData>) {
  const files: unknown = p.files;
  return Object.entries(requiredFields)
    .filter(([key]) => {
      const values = [
        p[key as keyof typeof requiredFields],
      ].flat() as unknown[];
      return (
        values.length === 0 ||
        (key === 'files' && !Array.isArray(files)) ||
        values.some((v) => !(typeof v === 'string' ? v.trim() : v))
      );
    })
    .map(([, label]) => label)
    .concat(
      Array.isArray(files) &&
        files.some((file: { filename?: unknown } | null) => {
          const filename = file?.filename;
          return typeof filename !== 'string' || !filename.trim();
        })
        ? 'ファイルの一覧のfilename'
        : [],
    );
}

function makeFormsUrl(data: Record<string, string>) {
  let url = formsUrl;
  for (const key of Object.keys(formsAttribute)) {
    if (Object.prototype.hasOwnProperty.call(data, key))
      url += '&' + formsAttribute[key] + '=' + encodeURIComponent(data[key]);
  }
  return url;
}

function App() {
  const [packageItem, setPackageItem] = useState<PackageData | null>();
  const [packages, setPackages] = useState<Record<string, PackageData>>({});
  const [addedPackages, setAddedPackages] = useState<
    Record<string, PackageData>
  >({});
  const [searchString, setSearchString] = useState('');
  const [loadModalString, setLoadModalString] = useState<string>('');
  const [loadModalStringIsValid, setLoadModalStringIsValid] = useState(false);

  useEffect(() => {
    async function load() {
      // Awaited last: a failed download must not leave the drafts unloaded,
      // because the next save would overwrite them.
      const loadingPackages = fetchPackages().then(setPackages);

      const tmpAddedPackges =
        (JSON.parse(localStorage.getItem('v3-packages') ?? '{}') as Record<
          string,
          PackageData
        >) ?? {};

      // migration v2 to v3
      const v2Data =
        (JSON.parse(localStorage.getItem('packages') ?? '{}') as Record<
          string,
          PackageData
        >) ?? {};
      if (Object.keys(v2Data).length !== 0) {
        tmpAddedPackges['_notify/update-v3'] = {
          id: '_notify/update-v3',
          developer: 'apm-web',
          name: '【お知らせ】apm-webの更新',
          overview:
            'パッケージデータの形式が変わりました。これまでのデータは下の説明欄にあります。お手数ですが必要な場合は再度入力をお願いします。',
          downloadURLs: [''],
          description: JSON.stringify(Object.values(v2Data), null, '  '),
          pageURL: '',
          latestVersion: '',
          files: [],
        };

        localStorage.setItem('v3-packages', JSON.stringify(tmpAddedPackges));
        localStorage.removeItem('packages');
      }
      // end migration

      setAddedPackages(tmpAddedPackges);

      await loadingPackages;
    }
    void load();
  }, []);

  const surveyComplete = useCallback(
    (json: PackageData) => {
      const newPackages = { ...addedPackages };
      newPackages[json.id] = json;
      setAddedPackages(newPackages);
      setPackageItem(json);
      localStorage.setItem('v3-packages', JSON.stringify(newPackages));
    },
    [addedPackages],
  );

  function loadModalStringChange(strJson: string) {
    try {
      const _json = JSON.parse(strJson) as PackageData | PackageData[];
      const json = Array.isArray(_json) ? _json : [_json];
      setLoadModalStringIsValid(json.some((p) => Object.hasOwn(p, 'id')));
    } catch {
      setLoadModalStringIsValid(false);
    }
    setLoadModalString(strJson);
  }

  const loadModalComplete = (strJson: string) => {
    const _json = JSON.parse(strJson) as PackageData | PackageData[];
    const json = Array.isArray(_json) ? _json : [_json];
    const newPackages = { ...addedPackages };

    json
      .filter((p) => Object.hasOwn(p, 'id'))
      .map((p) => (newPackages[p.id] = p));
    setAddedPackages(newPackages);
    localStorage.setItem('v3-packages', JSON.stringify(newPackages));
  };

  const incompletePackages = Object.values(addedPackages)
    .map((p) => ({ name: p.name || p.id, emptyFields: getEmptyFields(p) }))
    .filter(({ emptyFields }) => emptyFields.length > 0);

  function submit() {
    if (incompletePackages.length > 0) {
      Modal.getOrCreateInstance(
        document.querySelector('#incompleteModal')!,
      ).show();
      return;
    }

    const formsUrl = makeFormsUrl({
      data: JSON.stringify(Object.values(addedPackages), null, '  '),
    });

    if (formsUrl.length < 8000) {
      window.open(formsUrl);
    } else {
      const myModalEl = document.querySelector('#sendModal')!;
      const modal = Modal.getOrCreateInstance(myModalEl);
      modal.show();
    }
  }

  const options = {
    threshold: 0.3,
    keys: ['id', 'name', 'overview', 'description', 'developer'],
  };

  const merged = Object.values(Object.assign({}, packages, addedPackages));
  const ps = searchString
    ? new Fuse(merged, options).search(searchString).map((p) => p.item)
    : merged;
  function createItem(p: PackageData, badge?: string) {
    function removeItem(id: string) {
      const newPackages = { ...addedPackages };
      delete newPackages[id];
      setAddedPackages(newPackages);
      localStorage.setItem('v3-packages', JSON.stringify(newPackages));
    }

    return (
      <div
        className={
          'list-group-item list-group-item-action position-relative' +
          (packageItem &&
          Object.hasOwn(packageItem, 'id') &&
          p.id === (packageItem as { id: string }).id
            ? ' active'
            : '') +
          (ps.filter((pp) => pp.id === p.id).length > 0 ? '' : ' d-none')
        }
        key={p.id}
        onClick={() => setPackageItem(p)}
      >
        {badge === 'new' && <span className="badge bg-success me-2">New</span>}
        {badge === 'edit' && (
          <span className="badge bg-warning me-2">Edit</span>
        )}
        {p?.name ? p.name : p.id}
        {badge && ['new', 'edit'].includes(badge) && (
          <div
            className="position-absolute top-50 end-0 translate-middle-y fs-4 px-3"
            onClick={() => removeItem(p.id)}
          >
            ×
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-light">
      <div
        className="modal fade"
        id="sendModal"
        tabIndex={-1}
        aria-labelledby="sendModalLabel"
        aria-hidden="true"
      >
        <div className="modal-dialog modal-lg modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title" id="sendModalLabel">
                <i className="bi bi-send me-2"></i>プレビューと送信
              </h5>
              <button
                type="button"
                className="btn-close"
                data-bs-dismiss="modal"
                aria-label="Close"
              ></button>
            </div>
            <div className="modal-body">
              <form>
                <div className="mb-3">
                  <label htmlFor="message-text" className="col-form-label">
                    以下の文字列を送信ページのデータ欄にコピーアンドペーストしてください。
                  </label>
                  <textarea
                    className="form-control"
                    id="message-text"
                    value={JSON.stringify(
                      Object.values(addedPackages),
                      null,
                      '  ',
                    )}
                    rows={6}
                    readOnly
                  ></textarea>
                </div>
              </form>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                data-bs-dismiss="modal"
              >
                閉じる
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => window.open(makeFormsUrl({}))}
              >
                送信ページを開く
              </button>
            </div>
          </div>
        </div>
      </div>
      <div
        className="modal fade"
        id="incompleteModal"
        tabIndex={-1}
        aria-labelledby="incompleteModalLabel"
        aria-hidden="true"
      >
        <div className="modal-dialog modal-lg modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title" id="incompleteModalLabel">
                <i className="bi bi-exclamation-triangle me-2"></i>
                送信できません
              </h5>
              <button
                type="button"
                className="btn-close"
                data-bs-dismiss="modal"
                aria-label="Close"
              ></button>
            </div>
            <div className="modal-body">
              <p>
                次の欄が空です。入力して保存してください。送信しないパッケージは、一覧の「×」で削除できます。
              </p>
              <ul className="mb-0">
                {incompletePackages.map(({ name, emptyFields }, i) => (
                  <li key={i}>
                    {name}: {emptyFields.join('、')}
                  </li>
                ))}
              </ul>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                data-bs-dismiss="modal"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      </div>
      <div
        className="modal fade"
        id="loadModal"
        tabIndex={-1}
        aria-labelledby="loadModalLabel"
        aria-hidden="true"
      >
        <div className="modal-dialog modal-lg modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title" id="loadModalLabel">
                <i className="bi bi-send me-2"></i>パッケージデータの読み込み
              </h5>
              <button
                type="button"
                className="btn-close"
                data-bs-dismiss="modal"
                aria-label="Close"
              ></button>
            </div>
            <div className="modal-body">
              <form>
                <div className="mb-3">
                  <label htmlFor="loadModalText" className="col-form-label">
                    パッケージデータを以下の欄にコピーアンドペーストしてください。
                  </label>
                  <textarea
                    className={
                      'form-control' +
                      (loadModalStringIsValid ? '' : ' is-invalid')
                    }
                    id="loadModalText"
                    value={loadModalString}
                    onChange={(e) => loadModalStringChange(e.target.value)}
                    rows={6}
                    placeholder={
                      '例：\r\n' +
                      JSON.stringify([packages['aoytsk/easymp4']], null, '  ')
                    }
                  ></textarea>
                </div>
              </form>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                data-bs-dismiss="modal"
              >
                閉じる
              </button>
              <button
                type="button"
                className="btn btn-primary"
                data-bs-dismiss="modal"
                disabled={!loadModalStringIsValid}
                onClick={() => loadModalComplete(loadModalString)}
              >
                読み込む
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="d-flex flex-column h-100">
        <nav className="navbar navbar-expand-lg navbar-light">
          <div className="container-fluid">
            <a
              className="navbar-brand"
              href="https://team-apm.github.io/apm/"
              target="_blank"
              rel="noreferrer"
            >
              <span className="align-middle">apm-web</span>
            </a>
            <button
              className="navbar-toggler"
              type="button"
              data-bs-toggle="collapse"
              data-bs-target="#navbarSupportedContent"
              aria-controls="navbarSupportedContent"
              aria-expanded="false"
              aria-label="Toggle navigation"
            >
              <span className="navbar-toggler-icon"></span>
            </button>
            <div
              className="collapse navbar-collapse"
              id="navbarSupportedContent"
            >
              <ul className="navbar-nav me-auto mb-2 mb-lg-0">
                <li className="nav-item me-3">
                  <span
                    className="nav-link"
                    onClick={() => setPackageItem(null)}
                  >
                    <i className="bi bi-plus-square me-2"></i>
                    パッケージを作る
                  </span>
                </li>
                <li className="nav-item me-3">
                  <span
                    className="nav-link"
                    onClick={() => {
                      loadModalStringChange('');
                      Modal.getOrCreateInstance(
                        document.querySelector('#loadModal')!,
                      ).show();
                    }}
                  >
                    <i className="bi bi-filetype-json me-2"></i>
                    パッケージを読み込む
                  </span>
                </li>
                <li className="nav-item me-3">
                  <a
                    className="nav-link"
                    href="https://github.com/team-apm/apm-data/issues?q=is%3Aissue+label%3Aplugin%2Cscript"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <i className="bi bi-github me-2"></i>
                    みんなの送信パッケージを見る
                  </a>
                </li>
              </ul>
              <form className="d-flex">
                <button
                  className="btn btn-success"
                  onClick={submit}
                  type="button"
                  disabled={Object.values(addedPackages).length === 0}
                >
                  <i className="bi bi-send me-2"></i>
                  プレビューと送信
                </button>
              </form>
            </div>
          </div>
        </nav>
        <div className="flex-grow-1 overflow-auto">
          <div className="row g-0 h-100 card border-0 rounded-0">
            <div className="row g-0 h-100 card-body p-0">
              <div className="col-sm-3 d-flex flex-column h-100">
                <div className="input-group p-2">
                  <input
                    className="form-control shadow-none"
                    type="search"
                    name="name"
                    value={searchString}
                    placeholder="🔍検索"
                    onChange={(e) => setSearchString(e.target.value)}
                  />
                </div>
                <div className="overflow-auto h-100 list-group list-group-flush user-select-none">
                  {Object.values(addedPackages)
                    .filter(
                      (p) =>
                        !Object.prototype.hasOwnProperty.call(packages, p.id),
                    )
                    .map((p) => createItem(p, 'new'))}
                  {Object.values(addedPackages)
                    .filter((p) =>
                      Object.prototype.hasOwnProperty.call(packages, p.id),
                    )
                    .map((p) => createItem(p, 'edit'))}
                  {Object.values(packages)
                    .filter(
                      (p) =>
                        !Object.prototype.hasOwnProperty.call(
                          addedPackages,
                          p.id,
                        ),
                    )
                    .map((p) => createItem(p))}
                </div>
              </div>
              <div className="col-sm-9 overflow-auto h-100">
                {packageItem !== undefined && (
                  <SurveyComponent
                    packageItem={packageItem}
                    onComplete={surveyComplete}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
